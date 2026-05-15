#! /usr/bin/env node
import "./utility/proxy-env.js";
import { runMusic } from "./commands/music.js";
import { runDance } from "./commands/dance.js";
import { runSpin } from "./commands/spin.js";
import { runLogin } from "./commands/login.js";
import { runLyrics } from "./commands/lyrics.js";
import { runDj } from "./commands/dj.js";
import { runStatus } from "./commands/status.js";
import { runTeleport } from "./commands/teleport.js";

const subcommand = process.argv[2];

async function main(): Promise<void> {
  if (process.env.DEBUG) {
    console.log("Debug mode enabled (DEBUG=1)");
  }

  const spaceIdArg = process.argv[3];
  switch (subcommand) {
    case "music":
      await runMusic();
      break;
    case "lyrics":
      await runLyrics();
      break;
    case "dj":
      await runDj();
      break;
    case "dance":
      await runDance();
      break;
    case "spin":
      await runSpin();
      break;
    case "status":
      await runStatus();
      break;
    case "teleport":
      if (!spaceIdArg?.trim()) {
        console.error("Missing required argument: target display name");
        console.error(`Usage: ${process.argv[0]} teleport <name>`);
        process.exit(1);
      }
      await runTeleport(spaceIdArg);
      break;
    case "login":
      if (!spaceIdArg?.trim()) {
        console.error("Missing required argument: spaceId or Gather space URL");
        console.error(`Usage: ${process.argv[0]} login <spaceId-or-spaceUrl>`);
        process.exit(1);
      }
      await runLogin(spaceIdArg);
      break;
    default:
      if (subcommand === "-h" || subcommand === "--help" || !subcommand) {
        console.log(`
Usage: ${process.argv[0]} <command> [options]

Commands:
  music             Update Gather custom status from Apple Music (every 5s)
  lyrics            Post timed lyric lines from Apple Music to nearby chat
  dj                Stream audio as a guest (game WS guest flow; after host allows, waits for GuestPass Admitted then enterSpace + follow). Default guest name DJ (GATHER_GUEST_NAME)
  dance             Move randomly and show party emoji
  spin              Spin in place (faceDirection + 🌀 emote)
  status            Cycle random funny “productive work” custom statuses (dots animate each second)
  teleport <name>   Teleport to another user's exact position (prefix match on display name)
  login <spaceId>   Interactive Google OAuth login (opens browser); required space ID or space URL saved to ~/.config/gather/auth.json

Examples:
  ${process.argv[0]} music
  ${process.argv[0]} lyrics
  ${process.argv[0]} dj
  ${process.argv[0]} dance
  ${process.argv[0]} spin
  ${process.argv[0]} status
  ${process.argv[0]} teleport raph
  ${process.argv[0]} login <spaceId-or-spaceUrl>
`);
        process.exit(0);
      }
      console.error("Unknown command:", subcommand);
      console.error(`Run '${process.argv[0]} --help' for usage.`);
      process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
