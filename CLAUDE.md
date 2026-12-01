# CLAUDE.md — attendance-app

The Sunday check-in kiosk for New Song Fellowship (Next.js, Supabase, Vercel). GitHub: `newsong37857/nsfc-attendance`. It sends kiosk check-ins to the CRM (`nsfc-crm`), which runs the membership engine.

## Commands
```bash
npm run dev     # dev server
npm run build   # production build (also type-checks)
npm run lint
```

## Cloud sessions (claude.ai/code)

`.claude/settings.json` runs `.claude/cloud-setup.sh` at session start, which runs `npm ci` in a cloud session and does nothing on Mike's Mac.

- Works without any settings: code changes, `npm run lint`, `npx tsc --noEmit`.
- `npm run build` and `npm run dev` need the Supabase variables in the cloud environment; `.env.example` lists every setting the app reads. They point at the live database: nothing texts or writes church records without Mike's yes.
- Production deploys stay with Mike. From the cloud, push a branch and open a pull request.
