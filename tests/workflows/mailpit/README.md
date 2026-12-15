# Loopback email tests

The test service uses the archive and binary hashes in [release.json](release.json).
The pinned builds support Linux x86-64 and Apple Silicon macOS. The service
binds to loopback and requires no external mail account. Run these commands
at the repository root after installing Playwright and Chromium.

    npm run workflow:setup
    npm run test:mailpit
    npm run test:workflow-controls

Setup downloads the pinned archive from the official Mailpit release. The tests
check delivery, recipient isolation, link extraction and cleanup. Review local
artifacts under this folder before sharing them. Keep the fixture data synthetic.
