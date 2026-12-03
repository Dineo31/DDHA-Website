# DDHA Interview Platform

## Decisions
- Only the Agency has accounts
- Participants join by invitation link
- Agency approves every entry
- Voice by default, optional own video
- Audio-only recording
- Capacity counts the Agency host too
- Room opens 30 min before start
- Interview ends after 60s without Agency host

## Stack
Frontend: HTML/CSS/JS (this repo)
Backend: Node.js
Database + Agency auth + storage: Supabase
Calls + recording: LiveKit Cloud

## Build phases
1 Infrastructure
2 Database and security
3 Admin dashboard
4 Invitations and approvals
5 Voice
6 Video
7 Recording
8 Testing and deployment
