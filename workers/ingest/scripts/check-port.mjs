// Runs before `wrangler dev`. On Windows a second worker can start on a port that's already
// taken; the old one keeps answering with its old settings, which looks like .dev.vars is ignored.
import { connect } from "node:net";

const PORT = 8788;
const socket = connect({ host: "127.0.0.1", port: PORT, timeout: 1_000 });
const free = () => {
  socket.destroy();
  process.exit(0);
};
socket.on("error", free);
socket.on("timeout", free);
socket.on("connect", () => {
  socket.destroy();
  console.error(`A worker is already running on port ${PORT}. Stop it first (Ctrl+C in its terminal), then start this one.`);
  process.exit(1);
});
