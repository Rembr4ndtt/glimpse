# Security

Please report a vulnerability [privately on GitHub](https://github.com/Rembr4ndtt/pretty-chat/security/advisories/new), not in a public issue. Say what you did, what happened, and on which system.

Only the latest version gets fixes, so update first and check that it still happens.

## What counts

pretty-chat treats the text of a reply as untrusted, since it can quote a web page or a file someone else wrote. These are vulnerabilities:

- a reply, or a file you open, makes pretty-chat run a command, or write or delete a file outside its own temp folder
- anything is sent over the network
- another account on the computer can read your pasted pictures

Reading a picture that a reply shows is how it works. [What it reads and runs](README.md#what-it-reads-and-runs) lists the rest.
