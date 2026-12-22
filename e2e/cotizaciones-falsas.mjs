import { createServer } from "node:http";

createServer((_, response) => {
  response.setHeader("Content-Type", "application/json");
  response.end(
    JSON.stringify({
      result: "success",
      time_last_update_unix: Math.floor(Date.now() / 1000) - 3600,
      rates: { USD: 1, PYG: 6239, ARS: 1627, BRL: 5.67 },
    }),
  );
}).listen(3199, "127.0.0.1");
