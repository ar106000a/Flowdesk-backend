// This file owns the io instance
// index.js calls initSocket() to attach it to the HTTP server
// Controllers import { io } from here — no circular dependency

import { Server } from "socket.io";
import { verifyAccessToken } from "../middleware/authenticate.js";
import { getProjectMember } from "./projectAccess.js";

let io = null;

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.FRONTEND_URL || "http://localhost:3001",
      credentials: true,
    },
  });

  // Every connection must present the same access token the API uses
  io.use((socket, next) => {
    try {
      socket.data.userId = verifyAccessToken(socket.handshake.auth?.token).id;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket) => {
    // Projects this socket currently wants. The membership check takes a
    // moment, and the user may have left the page by the time it finishes.
    const wanted = new Set();

    console.log(`[Socket] Connected: ${socket.id}`);

    socket.on("join_project", async (projectId) => {
      wanted.add(projectId);
      const member = await getProjectMember(projectId, socket.data.userId);
      if (!member || !wanted.has(projectId)) return;
      socket.join(`project:${projectId}`);
      console.log(`[Socket] ${socket.id} joined project:${projectId}`);
    });

    socket.on("leave_project", (projectId) => {
      wanted.delete(projectId);
      socket.leave(`project:${projectId}`);
    });

    socket.on("disconnect", () => {
      console.log(`[Socket] Disconnected: ${socket.id}`);
    });
  });

  return io;
}

export function getIO() {
  if (!io)
    throw new Error("Socket.io not initialized — call initSocket() first");
  return io;
}
