// Shared HTTP helpers for AIFekr Connect routes.
import { NextResponse } from "next/server";
import { ALL_SCOPES, issuer, resourceUrl, MCP_PATH } from "./config";

export const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };
export const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
export const oauthJson = (body: object, status = 200) => NextResponse.json(body, { status, headers: NO_STORE });

export function protectedResourceMetadata() {
  return { resource: resourceUrl(), authorization_servers: [issuer()], scopes_supported: ALL_SCOPES, bearer_methods_supported: ["header"], resource_name: "AIFekr", resource_documentation: `${issuer()}/connect` };
}
export function resourceMetadataUrl() {
  return `${issuer()}/.well-known/oauth-protected-resource${MCP_PATH}`;
}
export function authServerMetadata() {
  const base = `${issuer()}/api/connect/oauth`;
  return {
    issuer: issuer(), authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, revocation_endpoint: `${base}/revoke`,
    response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"], scopes_supported: ALL_SCOPES,
    authorization_response_iss_parameter_supported: true, client_id_metadata_document_supported: false,
  };
}
export function unauthorized(error = "invalid_token", description = "Sign in to AIFekr to use this tool") {
  return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: description } }, {
    status: 401,
    headers: { ...NO_STORE, "WWW-Authenticate": `Bearer resource_metadata="${resourceMetadataUrl()}", error="${error}", error_description="${description}"` },
  });
}
