# Run the server over HTTP

Run the server over HTTP to use it from claude.ai, the Claude app on your phone, or any other remote client. You need:

- **A public `https://` address.** The server uses plain HTTP, so put a proxy with a TLS certificate in front of it.
- **An account with a login provider,** such as Google. The server uses the provider to check who's connecting.

The examples use `https://mcp.example.com` as the public address.

## 1. Register the server with your login provider

Create an OAuth client for a web application in your provider's console. For Google, that's [APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).

Set its redirect URI to exactly `https://mcp.example.com/oauth/callback`. Then copy the client ID and the client secret.

## 2. Start the server

This Docker Compose file uses Google. For another provider, see [Login settings](configuration.md#login).

```yaml
services:
  mcp-paprika:
    image: ghcr.io/bojanrajkovic/mcp-paprika:latest
    environment:
      PAPRIKA_EMAIL: you@example.com
      PAPRIKA_PASSWORD: "<your Paprika password>"
      TZ: America/New_York
      MCP_PUBLIC_URL: https://mcp.example.com
      MCP_OIDC_PRESET: google
      MCP_OIDC_CLIENT_ID: "<client ID>"
      MCP_OIDC_CLIENT_SECRET: "<client secret>"
      MCP_ALLOWED_EMAILS: you@example.com
      MCP_TRUST_PROXY: "true"
    volumes:
      - mcp-paprika-data:/data
    ports:
      - "127.0.0.1:3000:3000"
    restart: unless-stopped

volumes:
  mcp-paprika-data:
```

- **Keep the `/data` volume.** The server stores its copy of your library and the clients' logins there. Without the volume, everyone has to connect again after each restart.
- **If you use a folder from the host instead of a volume,** run `sudo chown -R 65532:65532 <folder>` first. The container runs as user 65532, which can't write to a folder that it doesn't own.
- **To check that the image came from this repository,** see [Verifying a published image](releasing.md#verifying-a-published-image).

You can also run the server without a container. Set `MCP_TRANSPORT=http` and the same variables, and then run `npx -y @bojanrajkovic/mcp-paprika`.

## 3. Put a proxy in front of it

Configure the proxy to send requests for your public address to port 3000, and to pass the client's IP address in a header. See [Behind a proxy](configuration.md#behind-a-proxy).

**Don't add a login to the proxy.** Chat clients can't get past it, and the server already has its own login.

| Proxy             | Notes                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| nginx or Caddy    | You need an open port and a certificate. Caddy gets the certificate for you.                                                |
| Cloudflare Tunnel | You don't need an open port. Set `MCP_CLIENT_IP_HEADER=cf-connecting-ip`.                                                   |
| Tailscale Funnel  | You don't need an open port. Tailscale Serve isn't enough, because only devices on your own Tailscale network can reach it. |

Then check the public address. The command should print the value of `MCP_PUBLIC_URL`:

```bash
curl -sf https://mcp.example.com/.well-known/oauth-authorization-server | jq -r .issuer
```

## 4. Connect a client

In claude.ai, open Settings → Connectors, and add a custom connector with the address `https://mcp.example.com/mcp`.

The server first shows a page with the address that will receive access to your recipes. Click Allow, and then log in with your provider. To skip that page for Claude, see [Consent page](configuration.md#consent-page).

## Kubernetes

The [`k8s/`](../k8s) folder has manifests to start from. Register the server with your login provider first, as in step 1.

1. In `30-deployment.yaml`, replace `<tag>`, `<public-host>`, and `<time-zone>`.
2. In `10-pvc.yaml`, replace `<storage-class>`.
3. Create the Secret, and then apply the rest with the commands below.
4. Create an ingress that sends requests to the `mcp-paprika` Service on port 80. `50-ingress.example.tailscale-funnel.yaml` is an example for Tailscale. Then set `MCP_TRUST_PROXY` to `"true"` in `30-deployment.yaml`, and apply the folder again.

```bash
kubectl apply -f k8s/00-namespace.yaml

kubectl -n mcp-paprika create secret generic mcp-paprika \
  --from-literal=PAPRIKA_EMAIL='you@example.com' \
  --from-literal=PAPRIKA_PASSWORD='...' \
  --from-literal=MCP_OIDC_CLIENT_ID='...' \
  --from-literal=MCP_OIDC_CLIENT_SECRET='...' \
  --from-literal=MCP_ALLOWED_EMAILS='you@example.com'

kubectl apply -k k8s/
kubectl -n mcp-paprika rollout status deploy/mcp-paprika
```

- **Run only one replica.** Two servers that write to the same `/data` would damage each other's files. To prevent that, the `Recreate` strategy stops the old pod before it starts the new one, so every update causes a short outage.
- **To update, change the image tag and apply the folder again.** Watch the rollout. If the new image doesn't start, the server stays down.
- **`kubectl delete -k k8s/` also deletes your data.** It deletes the namespace, and Kubernetes then deletes the Secret and the volume claim in that namespace.

## When something goes wrong

- **The server exits at startup.** Check the log for the reason. The usual causes are:
  - An invalid setting
  - A wrong Paprika password
  - A login provider that the server can't reach
  - A `/data` folder that the server can't write to
- **The server is running, but the data is old.** Look for `paprika login failed; starting on cached data` in the log. The health check doesn't contact Paprika, so a healthy container can still have old data.
- **A client has to log in again.** After a restart, check that `/data` is on a volume that survives the restart. A login also expires if nobody uses it for 30 days.
- **An update interrupts requests.** Kubernetes kills the pod after `terminationGracePeriodSeconds`. Set it to more than `MCP_HTTP_SHUTDOWN_DRAIN` plus 15 seconds. The server needs those 15 seconds to close connections and send its last traces.
- **The container is unhealthy under stdio.** The image's health check works only over HTTP.
