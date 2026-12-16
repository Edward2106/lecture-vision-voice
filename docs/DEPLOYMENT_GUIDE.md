# Verified deployment preparation

The final release uses Nitro node-server. Run in PowerShell from the repository root.

    Set-Location web
    $env:NITRO_PRESET = 'node-server'
    npm.cmd run build
    $env:HOST = '127.0.0.1'
    $env:PORT = '4180'
    node .output/server/index.mjs

Expected local URL is http://127.0.0.1:4180/. Routes /, /about, /evidence and /watch/demo-mock are served through SSR. Settings use the existing dialog. Upload the entire .output artifact to a compatible Node host only after approval. Use the Node version compatible with the installed Vite/Nitro toolchain. The current build was tested with the locally installed version recorded in runs/release-final.

For Cloudflare, remove the NITRO_PRESET variable before building and inspect .output/nitro.json. The default toolchain produces cloudflare-module with generated Wrangler preview/deploy configuration. Do not serve only .output/public. Validate the adapter again before selecting that deployment path.

No runtime inference credentials are required by the application. Keep all research packs and model weights excluded. Only the existing marked mock pack is cleared in this release. Aggregate Evidence results carry provisional-reference labels.

After owner approval, deploy the selected artifact using the hosting provider configuration. Public deployment remains unexecuted. Confirm HTTPS, service-worker scope, same-origin assets, cache headers and base URL on the real host after deployment.
