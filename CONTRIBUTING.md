# Contributing to RigTrace

Start by opening index.html locally. Please keep the runtime dependency-free and usable from a file URL.

## Reporting a problem

Include your browser and operating system, export format, expected result and observed result. A tiny synthetic example with invented names is ideal. Never attach a private place, someone else's model, real script source or a full report containing private paths.

## Changing a check

1. Add a failing example to tests/core.test.cjs. For the binary format extend tests/binary.test.cjs. For XML-specific behavior extend tests/browser.html and update the browser assertion count in the workflow.
2. Edit src/analyze.js for graph logic, src/xml.js or src/binary.js for parsing or src/app.js for presentation. Treat all imported strings as untrusted text.
3. Run `node --test tests/core.test.cjs tests/binary.test.cjs` and open tests/browser.html. Check the original demo and an invalid file.
4. Run `node tools/build.cjs` and confirm dist/RigTrace.html works offline.
5. Explain the problem, your change, potential false positives and how you checked it in your pull request.

Keep generated builds out of commits. Use original or redistributable fixtures. Contributions are licensed under the project's MIT license.
