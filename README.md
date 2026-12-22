# HabitTracker

A mobile habit tracker built with **React Native (Expo)** that helps you build daily consistency with instant state updates, streak tracking, weekly stats, and local reminder notifications.

## Features
- **Add, Complete & Delete Habits:** Instantly add new habits, mark them done for today, reset today's progress, or delete habits.
- **Streak Tracking:** Automatically calculates current and best streaks per habit.
- **Weekly Progress Chart:** Visualizes Monday–Sunday completions and overall weekly completion percentage.
- **Local Reminders:** Schedule daily notifications with customizable times and quick presets (`8:00 AM`, `12:30 PM`, `8:00 PM`).
- **Offline Persistence:** Saves habits and progress locally using `AsyncStorage`.
- **Responsive & Friendly Empty State:** Fits small phone screens with a clear prompt when no habits exist yet.

## Tech Stack
- React Native (Expo)
- `@react-native-async-storage/async-storage`
- `expo-notifications`

## Screenshots
| Habit List | Empty State |
| --- | --- |
| ![Habit List](./habits-list.png.jpg) | ![Empty State](./empty-state.png.jpg) |

## How to Run Locally
1. Install dependencies:
   npm install
2. Start the Expo dev server:
   npx expo start
3. Open the app in **Expo Go** on Android/iOS by scanning the QR code (local notifications require a mobile device/Expo Go rather than web preview).
