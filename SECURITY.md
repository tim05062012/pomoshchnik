# Security policy

## Supported versions

Only the latest release receives fixes.

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability reporting on this repository (**Security → Report a vulnerability**) or contact the maintainer through the profile page. We aim to respond within a few days.

When reporting, include:

- affected version and platform;
- steps to reproduce;
- impact and any proof-of-concept;
- suggested fix if you have one.

## Scope

In scope: Electron preload isolation, IPC handlers, provider OAuth flows, local phone server, sync encryption, MCP/plugin execution, terminal command safeguards and file tool sandboxing.

Out of scope: issues requiring physical access to an unlocked device, provider-side vulnerabilities, and warnings caused by the unsigned Windows installer (SmartScreen) unless the binary itself is tampered with.
