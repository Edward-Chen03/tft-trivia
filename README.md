<h1 align="center"> TFT Rolldown </h1> <br>
<p align="center">
https://tft-rolldown-trivia.pages.dev
</p>

## Introduction

TFT Rolldown is a daily trivia game for Teamfight Tactics, covering the champions, traits, items and augments of every set. Two new games open every day at midnight, and players can sign in to keep their stats, build streaks and climb the leaderboards.

## Features/Specifications

Features
- Highroll: 7 "name a ..." prompts a day, where rarer answers score more and typos are forgiven
- TFTordle: 7 daily puzzles with a new clue after every wrong guess
- Explore: unlimited Highroll, TFTordle and trivia for any set, or all of them at once
- Archive calendar for replaying past days
- Guest play, accounts, stats, streaks and leaderboards

Specifications
- TypeScript/CSS
- React and Vite
- Supabase (PostgreSQL, Auth and Edge Functions)
- Python
- GitHub Actions
- Cloudflare Pages

## Installation

If you would like to run this application locally, please download the repository (Git LFS is needed for the icons) and run npm install and then npm run dev in the client directory. No accounts or keys are needed: without a database, the games run entirely in the browser.

## What I Learned

- Database Design & Security: Designed PostgreSQL tables for players, stored puzzles, games and leaderboards in Supabase, with the answers, timer and scoring kept on the server.

- Authentication: Integrated Google sign-in alongside guest play, so guests keep their games when they create an account.

- Data Pipelines: Built Python scripts that turn CommunityDragon and Riot Data Dragon game files into clean data and icons for every set.

- Automation & Deployment: Used GitHub Actions to check for new game data every day, run the tests and publish the site to Cloudflare Pages.

- Fuzzy Text Matching: Implemented typo, nickname and partial-name matching so players can answer in their own words.

## Disclaimer

TFT Rolldown isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
