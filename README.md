# SWAYYSL

An independent, production-oriented AI-powered local marketplace inspired by modern classifieds workflows (buying, selling, real-time chat, moderation), enhanced with a Hindi/English/Hinglish Voice Assistant.

## Current Status
- **Backend (`backend/`)**: Node.js + Express MVC architecture, MongoDB/Mongoose domain models, JWT access + refresh token rotation, bcrypt password hashing, Zod validation, NoSQL input sanitization, rate limiting, Helmet, CORS, role-based routes, atomic inventory reservation, and provider-verified refunds.
- **Frontend (`frontend/`)**: React + Vite + TypeScript + Tailwind CSS with panel-based structure (`public`, `seller`, `admin`), React Hook Form + Zod auth pages, Axios 401 refresh interceptor, and protected role dashboards.

## Prerequisites
- Node.js 20.19+ (verified on v24.13.0)
- MongoDB 8+ (local `mongod` or MongoDB Atlas)

## Environment Setup
1. Backend:
   ```bash
   cd backend
   cp .env.example .env
   # Set strong MONGO_URI, JWT_SECRET, and JWT_REFRESH_SECRET values
   ```
2. Frontend:
   ```bash
   cd frontend
   cp .env.example .env
   ```

## Run Locally
```bash
# Terminal 1 - Backend
cd backend
npm install
npm run dev

# Terminal 2 - Frontend
cd frontend
npm install
npm run dev
```

## Run Tests
```bash
# Backend integration tests (uses mongodb-memory-server)
cd backend
npm test

# Frontend TypeScript & Vite production build check
cd frontend
npm run build
```
