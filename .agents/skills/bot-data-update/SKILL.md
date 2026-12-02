---
name: bot-monthly-data-update
description: This is a skill for dictating how to update monthly usage data (and teams usage) in the bot. This skill contains all steps required to update the bot's data
---

<!-- Tip: Use /create-skill in chat to generate content with agent assistance -->

In order to update the bot's monthly data, do the following in exact order:
- perform a github account switch (make sure it's pokedev account active)
- create a branch for previous month data update (format: `feature/data-update-{month:3}-{year:4}`)
- commit all data with a data update message
- run tests (fix errors + commit changes - if needed)
- push branch to remote
- create a pr
- merge PR to master
- checkout master
- pull master
- delete created branch
- switch back the github active account

Note: The bot data should have already been updated/changed. The files changes should be present but may not necessarily have been already staged for commit before starting this process.