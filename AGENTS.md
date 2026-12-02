# Forma agent instructions

This file is the canonical source of agent instructions for the Forma repository.

- Respond to the user in Spanish.
- Write code, code comments, commit messages, and pull requests in English unless the user requests another language.
- Omit co-author trailers from commits and pull request descriptions.
- Use `SettingsSkeleton` and `SettingsLoading` from `src/SettingsSkeleton.tsx` for predictable loading layouts. Match the content structure and keep loaded data visible during background refreshes.
- When a user request changes the repository, verify the result and create a local Git commit for that request before reporting it complete. Include only changes that belong to the request.
