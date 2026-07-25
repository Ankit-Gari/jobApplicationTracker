# AppTrack — Job Application Tracker

A small tool for tracking job/internship applications during placement season. Built for personal use and shared with a few friends — not a public product.

## Features

- Application pipeline with flexible interview rounds (add/rename stages per company, not locked to a fixed template)
- Deadline-first dashboard — see what needs action soonest, at a glance
- Rejected-applications view, tracking which round each rejection happened at
- Dark mode
- Google sign-in, with each user's data scoped to their own account

## Tech Stack

- **Frontend:** Vite + React
- **Backend:** Supabase (Postgres, Auth, Row Level Security)
- **Hosting:** Render

## Running Locally

1. Clone the repo
   ```
   git clone https://github.com/Ankit-Gari/jobApplicationTracker.git
   cd jobApplicationTracker
   ```
2. Install dependencies
   ```
   npm install
   ```
3. Create a `.env.local` file in the project root with the following variables (get actual values from your own Supabase project — do not commit this file):
   ```
   VITE_SUPABASE_URL=your-project-url
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```
4. Run the dev server
   ```
   npm run dev
   ```

## Note

This is a personal project built for my own use and shared with a few friends. Not currently accepting external contributions.
