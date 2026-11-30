// Preload in the disposable Next process and its workers only.
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS preload required by NODE_OPTIONS=--require */
const net = require("node:net");
const http = require("node:http");
const original = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof options === "object" ? options.host : args[1];
  if (typeof host === "string" && !["localhost", "127.0.0.1", "::1"].includes(host)) {
    throw new Error("External TCP connection blocked during visual audit");
  }
  return original.apply(this, args);
};
const writeHead = http.ServerResponse.prototype.writeHead;
http.ServerResponse.prototype.writeHead = function (...args) {
  this.setHeader("X-Dental-Visual-Fixture", "a04-local");
  return writeHead.apply(this, args);
};
