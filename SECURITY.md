# Security

OpenCode Browse controls a real browser profile: the agent may read page content, interact with tabs, and use existing logins/extensions. Use a dedicated browser profile for testing when possible. Do not expose private tabs, credentials, one-time codes, payments, or production data to an agent.

Recording captures the selected Browse tab to a local file. Interactive Pi asks before starting capture. Review the MP4 and manifest before publication. Recording is evidence, not a security boundary or proof that the tested feature passed.

The extension runs with Pi host permissions and delegates browser access to Browse. It does not create a VM or install software automatically. Report vulnerabilities privately to the repository maintainer.
