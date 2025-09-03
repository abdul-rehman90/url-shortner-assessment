import express from "express";
import { createServer } from "http";
import { Server, Socket } from "socket.io";

const PORT = 3000;

// In-memory data stores (async wrappers)
const urlStore: Map<string, string> = new Map();
const clients: Map<string, Socket> = new Map();

// Async wrappers for urlStore
async function setUrlAsync(code: string, url: string) {
    return new Promise<void>((resolve) => {
        urlStore.set(code, url);
        setImmediate(resolve);
    });
}
async function getUrlAsync(code: string): Promise<string | undefined> {
    return new Promise((resolve) => {
        setImmediate(() => resolve(urlStore.get(code)));
    });
}

// Generate a random 10-character code
function randomId(len = 10): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let s = "";
    for (let i = 0; i < len; i++)
        s += chars[Math.floor(Math.random() * chars.length)];
    return s;
}

// Express app setup
const app = express();
app.use(express.json());

// Create an HTTP server using the Express app
const httpServer = createServer(app);

// Create a Socket.IO server
const io = new Server(httpServer, {
    path: "/ws",
    cors: { origin: "*" },
});

// Handle Socket.IO connections
io.on("connection", (socket: Socket) => {
    const clientId = socket.handshake.query.clientId as string || "";

    if (!clientId) {
        socket.disconnect(true);
        return;
    }

    if (clientId) {
        clients.set(clientId, socket);

        socket.on("disconnect", () => {
            clients.delete(clientId);
        });
    }
    // Example: Listen for a request from client to shorten a URL via Socket.IO
    socket.on("shortenURL", async (data) => {
        const { url } = data || {};
        console.log("Received shortenURL request:", url);
        if (!url || typeof url !== "string") {
            socket.emit("message", {
                type: "error",
                id: randomId(6),
                data: { error: "Missing or invalid 'url' in request" },
            });
            return;
        }
        const code = randomId(10);
        await setUrlAsync(code, url);
        const shortenedURL = `${socket.handshake.headers.origin || "http://localhost:" + PORT}/${code}`;
        const msgId = randomId(6);
        // Reliable delivery with retry
        let attempts = 0;
        const maxAttempts = 5;
        const sendShortened = () => {
            if (attempts >= maxAttempts) {
                console.error(`Failed to deliver shortened URL to client ${clientId} after ${maxAttempts} attempts.`);
                return;
            }
            attempts++;
            socket.emit("message", {
                type: "shortenedURL",
                id: msgId,
                data: { shortenedURL },
            });
        };
        sendShortened();
        let acked = false;
        const ackHandler = (msg: any) => {
            if (msg && msg.id === msgId) {
                acked = true;
                socket.off("ack", ackHandler);
            }
        };
        socket.on("ack", ackHandler);
        // Retry every 2 seconds if not acked
        const retryInterval = setInterval(() => {
            if (acked) {
                clearInterval(retryInterval);
            } else {
                sendShortened();
            }
        }, 2000);
    });
    socket.on("ack", (msg) => {
        if (msg && msg.id) {
            console.warn(`ACK received from client ${clientId} for id: ${msg.id}`);
        }
    });
});

// Endpoint to create a shortened URL
app.post("/url", async (req, res) => {
    const { url } = req.body || {};
    const clientId = (req.query.clientId as string) || "";
    if (!url || typeof url !== "string")
        return res.status(400).json({ error: "Missing 'url' in request body" });
    if (!clientId)
        return res.status(400).json({ error: "Missing 'clientId' query param" });

    const code = randomId(10);
    console.log("Generated code:", code);
    await setUrlAsync(code, url);
    const shortenedURL = `${req.protocol}://${req.get("host")}/${code}`;

    const socket = clients.get(clientId);
    if (socket && socket.connected) {
        const msgId = randomId(6);
        // Reliable delivery with retry
        let attempts = 0;
        const maxAttempts = 5;
        const sendShortened = () => {
            if (attempts >= maxAttempts) {
                console.error(`Failed to deliver shortened URL to client ${clientId} after ${maxAttempts} attempts.`);
                return;
            }
            attempts++;
            socket.emit("message", {
                type: "shortenedURL",
                id: msgId,
                data: { shortenedURL },
            });
        };
        sendShortened();
        let acked = false;
        const ackHandler = (msg: any) => {
            if (msg && msg.id === msgId) {
                acked = true;
                socket.off("ack", ackHandler);
            }
        };
        socket.on("ack", ackHandler);
        // Retry every 2 seconds if not acked
        const retryInterval = setInterval(() => {
            if (acked) {
                clearInterval(retryInterval);
            } else {
                sendShortened();
            }
        }, 2000);
    }
    console.log("Shortened URL created:", shortenedURL);

    res.status(202).json({
        status: "accepted",
        message: "Shortened URL will be sent over Socket.IO if connected.",
    });
});

// Endpoint to retrieve the original URL
app.get("/:code", async (req, res) => {
    const code = req.params.code;
    const original = await getUrlAsync(code);
    if (!original) return res.status(404).json({ error: "Not found" });
    // Return JSON with the original URL
    res.json({ url: original });
});

httpServer.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(
        `Socket.IO endpoint: ws://localhost:${PORT}/ws?clientId=YOUR_ID`
    );
});
