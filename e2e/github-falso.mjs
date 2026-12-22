// Reemplaza a GitHub en las pruebas: el código que llega al callback es el usuario que entra.
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === "https://github.com/login/oauth/access_token") {
    const { code, code_verifier, client_secret } = JSON.parse(init.body);
    return Response.json(code_verifier && client_secret === "secreto" ? { access_token: code } : { error: "bad" });
  }
  if (url === "https://api.github.com/user") {
    return Response.json({ login: init.headers.Authorization.replace("Bearer ", "") });
  }
  return real(input, init);
};
