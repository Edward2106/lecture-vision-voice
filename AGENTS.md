<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## LectureSight rules
- Built-in lecture packs are static files under public/packs/ fetched via src/lib/packs.ts. User-imported ZIP packs stay in browser IndexedDB and use scoped Blob URLs in the same player. Never upload or copy imported packs to public/packs/. No backend, AI calls, analytics or secrets — the app only plays offline-made output.
- Every fetched pack file is validated and HTML (SPA fallback) bodies are treated as missing, so bad packs show a notice instead of crashing.
- Never show grounded_score or any metric as measured performance; mock packs must show "MOCK DATA: not real pipeline output".
- Theme/font preference is applied before paint by an inline script in __root.tsx (preferencesBootScript) to avoid a flash.
