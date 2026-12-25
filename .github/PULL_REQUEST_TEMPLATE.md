## Summary

<!-- Describe what this PR changes and why. -->

## Change Type

- [ ] Bug fix
- [ ] New feature
- [ ] Security / hardening
- [ ] Documentation / templates
- [ ] Refactor / chore

## Security & Quota Checklist

- [ ] No secrets, `.dev.vars`, `.env`, passcodes, or personal IDs committed
- [ ] Does not weaken `MAX_STORAGE_BYTES` quota guard or rate limiting
- [ ] Preserves `public/_headers` CSP compatibility with E2EE & previews
- [ ] Does not auto-preview burn-after-reading links on `/f/:id`

## Verification

- [ ] `pnpm run check` (`check:secrets` + `typecheck` + `test`)
- [ ] `pnpm run build:all`
