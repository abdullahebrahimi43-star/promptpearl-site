# PromptPearl Studio (web)

The website version of PromptPearl AI at https://promptpearl.app/app/ — a classic website layout
(top menu, tool sidebar, big workspaces) using the same backend, account and credits as the phone app.

- Plain HTML/CSS/JavaScript, no build step. Sign-in through Supabase (loaded from the jsDelivr CDN).
- `config.js` holds PUBLIC values only (Supabase URL + anon key, API address) — the same ones inside the phone app.
- To publish: copy this folder into `promptpearl-site/app/` and push.
- Web payments: "coming soon" until Stripe / RevenueCat Web Billing is added.
- Cartoon Studio on the web: characters, stories, storyboard (draw/animate/voice, bulk), episode builder.
