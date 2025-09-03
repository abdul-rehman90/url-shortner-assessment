import { io } from "socket.io-client";

const clientId = process.argv[2] || "client-1";
const socket = io("http://localhost:3000", {
  path: "/ws",
  query: { clientId },
});

socket.on("connect", () => {
  console.log("Client connected:", clientId);
});

socket.on("message", (msg) => {
  if (msg && msg.data) {
    console.log("Received:", msg.data);
    // ACK back
    if (msg.id) {
      socket.emit("ack", { id: msg.id });
      console.log("ACK sent:", msg.id);
    }
  }
});
