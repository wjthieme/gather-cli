/**
 * Teleport the logged-in user to another **SpaceUser**'s grid tile (by display-name match).
 */
import WebSocket from "ws";
import { ensureLoggedIn, type GatherCredentials } from "../utility/auth.js";
import {
  createGatherConnection,
  type GatherFaceDirection,
  matchSpaceUserByNameQuery,
  mergeSpaceUserDirectionsFromGameMessage,
  mergeSpaceUserGridPositionsFromGameMessage,
  mergeSpaceUserNamesFromGameMessage,
  sendFaceDirection,
  sendTeleport,
  validateAccountMatch,
} from "../utility/gather-ws.js";
import { debug } from "../utility/debug.js";

const WAIT_FOR_TARGET_MS = 45_000;
const POLL_MS = 150;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getSpaceUserIdFromState(creds: GatherCredentials): string | null {
  return creds.spaceUserId ?? null;
}

async function ensureCredentials(): Promise<GatherCredentials> {
  const creds = await ensureLoggedIn();
  if (!creds.spaceId || !creds.authUserId) {
    console.error("Missing spaceId or authUserId. Run: yarn start login");
    process.exit(1);
  }
  return creds;
}

function formatNameList(names: Map<string, string>): string {
  const list = [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  if (list.length === 0) return "(no names in game state yet)";
  return list.join(", ");
}

export async function runTeleport(targetQuery: string): Promise<void> {
  const query = targetQuery.trim();
  if (!query) {
    console.error("Missing target name. Usage: gather teleport <name>");
    process.exit(1);
  }

  const creds = await ensureCredentials();
  await validateAccountMatch(creds);

  const selfSpaceUserId = getSpaceUserIdFromState(creds);
  if (!selfSpaceUserId) {
    console.error("Missing spaceUserId. Run: yarn start login (and open your space once).");
    process.exit(1);
  }

  const positions = new Map<string, { x: number; y: number }>();
  const directions = new Map<string, GatherFaceDirection>();
  const names = new Map<string, string>();

  let ws: WebSocket | null = null;
  let done = false;

  const ingest = (msg: unknown): void => {
    mergeSpaceUserGridPositionsFromGameMessage(msg, positions);
    mergeSpaceUserDirectionsFromGameMessage(msg, directions);
    mergeSpaceUserNamesFromGameMessage(msg, names);
  };

  try {
    ws = await createGatherConnection(
      creds,
      () => {
        ws = null;
      },
      undefined,
      { onGameMessage: ingest }
    );

    const deadline = Date.now() + WAIT_FOR_TARGET_MS;
    while (!done && Date.now() < deadline) {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        throw new Error("Game WebSocket closed while waiting for target user.");
      }

      const match = matchSpaceUserByNameQuery(names, query, { excludeSpaceUserId: selfSpaceUserId });
      if (match.kind === "ambiguous") {
        const who = match.matches.map((m) => m.displayName).join(", ");
        console.error(`Multiple users match "${query}": ${who}`);
        console.error("Use a longer or exact display name.");
        process.exit(1);
      }
      if (match.kind === "unique") {
        const pos = positions.get(match.spaceUserId);
        if (pos) {
          const direction = directions.get(match.spaceUserId) ?? "Down";
          sendTeleport(ws, selfSpaceUserId, pos.x, pos.y, direction);
          sendFaceDirection(ws, selfSpaceUserId, direction);
          console.log(
            `Teleported to ${match.displayName} at (${pos.x}, ${pos.y}) facing ${direction}.`
          );
          debug("teleport: target", match.spaceUserId.slice(0, 8) + "…", pos, direction);
          done = true;
          break;
        }
        debug("teleport: found", match.displayName, "— waiting for position…");
      }

      await sleep(POLL_MS);
    }

    if (!done) {
      const match = matchSpaceUserByNameQuery(names, query, { excludeSpaceUserId: selfSpaceUserId });
      if (match.kind === "unique") {
        console.error(
          `Found "${match.displayName}" in the space but no position yet (are they online?). Try again in a moment.`
        );
      } else {
        console.error(`No user matching "${query}" in this space.`);
        console.error("Users seen:", formatNameList(names));
      }
      process.exit(1);
    }

    await sleep(400);
  } finally {
    ws?.terminate();
  }
}
