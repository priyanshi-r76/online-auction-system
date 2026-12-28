# Online Auction System

A web auction with automatic (proxy) bidding, powered by a max-heap written in C, with a tamper-evident bid log.

## Features
- Register, log in and sell items with a starting price, bid step, reserve and end time
- Automatic bidding: set a private maximum and the price rises only as far as needed
- Search, category filter, countdowns and a personal dashboard
- Hash-chained bid log with a one-click integrity check

## Architecture
    React (Vite)  ->  Node.js + Express  ->  C bidding engine (max-heap)
                             |
                          SQLite

Node sends the engine one command per line and reads one line of JSON back. SQLite is the permanent record, and the heaps are rebuilt from it on startup.

## Design decisions
- **Max-heap:** the leader is the root and the runner-up is one of its two children. A bid costs O(n) to find the bidder and O(log n) to reorder.
- **Ties:** the earlier bid wins.
- **Money:** stored as integer paise to avoid rounding errors.
- **Concurrency:** writes are queued, so two bids never act on the same old price.

## Security
- Passwords hashed with scrypt and a per-user salt
- HttpOnly, SameSite session cookies; only a hash of each token is stored
- Custom request header as a CSRF defence
- Temporary lockout after 5 failed logins
- Other users never receive your maximum bid
- Each bid stores SHA-256 of its contents plus the previous hash

## Run it
Needs Node.js 24 and GCC.

    npm install
    npm run build    # compile the C engine
    npm run web      # build the website
    npm start        # http://localhost:3000

Tests: `npm test` (API). Engine tests: `cd engine` then `gcc engine.c test_engine.c -o test_engine` and run it.

## Limitations
- The log detects edits, but someone who controls the whole database could rebuild the chain, and removing the newest bids goes unnoticed
- Login lockout is kept in memory and can be abused to lock out another user
- One server process, up to 1023 auctions; the page refreshes by polling every 5 seconds
- No payments, photos, email checks or admin screens

## Background
Started as a college group project (C max-heap auction) and rebuilt with AI assistance.
