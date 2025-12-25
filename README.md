# StudySync - Collaborative Study Planning Application

A real-time collaborative task management application built with React and Firebase, designed for students and study groups to coordinate tasks, track progress, and maintain accountability.

## Overview

StudySync provides a shared workspace where team members can create task boards, assign work, set deadlines, and monitor completion in real-time. The application uses Firebase for authentication, data storage, and real-time synchronization.

## Core Features

### Task Management
- Create, edit, and delete tasks with metadata (title, description, deadline, assignee)
- Real-time task synchronization across all connected clients
- Optimistic UI updates for immediate feedback
- Task completion tracking with visual indicators
- Overdue and upcoming deadline detection

### Board Management
- Create multiple task boards for different projects
- Add collaborators to boards (by email address)
- Role-based access control (owner/member)
- Board-level statistics and progress tracking

**Note:** The current implementation adds collaborators directly to the board without sending email notifications. In production, this would be enhanced with Firebase Cloud Functions to send invitation emails via SendGrid or similar service.

### Search and Filtering
- Full-text search across task titles and descriptions
- Filter by status (all/active/completed)
- Sort by deadline, creation date, or alphabetically

### Real-time Collaboration
- Live task updates visible to all board members
- Presence indicators showing active users
- Automatic conflict resolution using server timestamps

### Notifications
- Automatic alerts for tasks due within 24 hours
- Visual indicators for overdue tasks
- In-app notification system

## Technical Architecture

### Frontend Stack
- **React** - Component-based UI with hooks
- **Lucide React** - Icon library
- **Tailwind CSS** - Utility-first styling (core classes only)
- **Custom CSS** - Animations and transitions

### Backend Stack
- **Firebase Authentication** - User management
- **Cloud Firestore** - NoSQL database with real-time capabilities
- **Firebase Security Rules** - Data access control

### Design System
- Dark theme with slate/indigo color palette
- Glassmorphism effects with backdrop blur
- Space Mono and Playfair Display typography
- Smooth animations and micro-interactions

## Installation

### Prerequisites
- Node.js 16 or higher
- npm or yarn package manager
- Firebase account (free tier sufficient)

### Step 1: Clone and Install Dependencies

```bash
# Create React application
npx create-react-app study-sync
cd study-sync

# Install required dependencies
npm install lucide-react firebase
```

### Step 2: Firebase Project Setup

1. Create a new project at [Firebase Console](https://console.firebase.google.com)
2. Enable Authentication (Email/Password and/or Google provider)
3. Create a Firestore Database in production mode
4. Register a web app and copy the configuration object

### Step 3: Configure Environment Variables

Create a `.env` file in the project root:

```env
REACT_APP_FIREBASE_API_KEY=your_api_key
REACT_APP_FIREBASE_AUTH_DOMAIN=your_auth_domain
REACT_APP_FIREBASE_PROJECT_ID=your_project_id
REACT_APP_FIREBASE_STORAGE_BUCKET=your_storage_bucket
REACT_APP_FIREBASE_MESSAGING_SENDER_ID=your_messaging_sender_id
REACT_APP_FIREBASE_APP_ID=your_app_id
REACT_APP_FIREBASE_MEASUREMENT_ID=your_measurement_id
```

### Step 4: Configure Firestore Security Rules

Navigate to Firestore Database > Rules in Firebase Console and apply the following:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Helper function to verify board membership
    function isBoardMember(boardId) {
      return request.auth.uid in get(/databases/$(database)/documents/boards/$(boardId)).data.members;
    }
    
    // Boards collection rules
    match /boards/{boardId} {
      allow read: if request.auth != null && isBoardMember(boardId);
      allow create: if request.auth != null;
      allow update, delete: if request.auth != null && 
        resource.data.createdBy == request.auth.uid;
      
      // Tasks subcollection rules
      match /tasks/{taskId} {
        allow read, write: if request.auth != null && isBoardMember(boardId);
      }
    }
    
    // User documents rules
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

### Step 5: Run the Application

```bash
# Development server
npm start

# Production build
npm run build

# Deploy to Firebase Hosting
npm run deploy
```

The application will be available at `http://localhost:3000`

## Data Structure

### Firestore Collections

```
boards/{boardId}
├── id: string
├── name: string
├── description: string
├── createdBy: userId
├── members: array<{uid, email, displayName, role, joinedAt}>
├── createdAt: timestamp
├── lastModified: timestamp
├── taskCount: number
├── completedCount: number
└── tasks/{taskId}
    ├── id: string
    ├── title: string
    ├── description: string
    ├── deadline: timestamp
    ├── assignedTo: email
    ├── priority: string
    ├── tags: array<string>
    ├── completed: boolean
    ├── createdBy: userId
    ├── createdAt: timestamp
    ├── lastModified: timestamp
    ├── completedAt: timestamp
    └── completedBy: userId

users/{userId}
├── uid: string
├── email: string
├── displayName: string
├── photoURL: string
├── createdAt: timestamp
├── emailVerified: boolean
└── boards: array<boardId>
```

## Key Implementation Details

### Optimistic Updates

The application implements optimistic UI updates for instant feedback:

1. User action triggers immediate UI update
2. Request sent to Firebase asynchronously
3. Real-time listener receives confirmed data
4. Optimistic update cleared and replaced with server data

```javascript
const updateTask = async (taskId, updates) => {
  setOptimisticUpdates(prev => ({
    ...prev,
    [taskId]: { ...tasks.find(t => t.id === taskId), ...updates }
  }));

  await updateDoc(doc(db, `boards/${boardId}/tasks/${taskId}`), {
    ...updates,
    lastModified: serverTimestamp()
  });
};
```

### Real-time Synchronization

Firebase onSnapshot listeners provide live updates:

```javascript
useEffect(() => {
  if (!activeBoard) return;

  const unsubscribe = onSnapshot(
    collection(db, `boards/${activeBoard.id}/tasks`),
    (snapshot) => {
      const tasks = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setTasks(tasks);
    }
  );

  return () => unsubscribe();
}, [activeBoard]);
```

### Conflict Resolution

- **Strategy**: Last-write-wins with server timestamps
- **Implementation**: All updates include `lastModified: serverTimestamp()`
- **User Feedback**: Optimistic updates show "Saving..." indicator
- **Recovery**: Real-time listeners override stale optimistic updates

### Setup Cloud Functions

```bash
firebase init functions
cd functions
npm install nodemailer
```

### Example: Deadline Reminder Function

```javascript
const functions = require('firebase-functions');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

admin.initializeApp();

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: 'your-email@gmail.com',
    pass: 'your-app-password'
  }
});

exports.sendDeadlineReminders = functions.pubsub
  .schedule('0 9 * * *')
  .timeZone('America/New_York')
  .onRun(async (context) => {
    const db = admin.firestore();
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    
    const boardsSnapshot = await db.collection('boards').get();
    
    for (const boardDoc of boardsSnapshot.docs) {
      const board = boardDoc.data();
      const tasksSnapshot = await boardDoc.ref.collection('tasks').get();
      const upcomingTasks = tasksSnapshot.docs
        .map(doc => doc.data())
        .filter(task => {
          if (task.completed) return false;
          const deadline = task.deadline.toDate();
          return deadline >= now && deadline <= tomorrow;
        });
      
      if (upcomingTasks.length > 0) {
        for (const member of board.members) {
          await transporter.sendMail({
            from: 'StudySync',
            to: member.email,
            subject: `${upcomingTasks.length} task(s) due tomorrow`,
            html: `
              <h2>Upcoming Deadlines for ${board.name}</h2>
              <ul>
                ${upcomingTasks.map(task => `
                  <li>${task.title} - Due ${task.deadline.toDate().toLocaleDateString()}</li>
                `).join('')}
              </ul>
              <p>Log in to StudySync to view and complete these tasks.</p>
            `
          });
        }
      }
    }
    
    return null;
  });
```

Deploy with:
```bash
firebase deploy --only functions
```

## Project Structure

```
study-sync/
├── public/
│   └── index.html
├── src/
│   ├── App.jsx              # Main application component
│   ├── App.css              # Global styles and animations
│   ├── firebase-config.js   # Firebase configuration and services
│   └── index.js             # Application entry point
├── functions/               # Cloud Functions (optional)
│   ├── index.js
│   └── package.json
├── .env                     # Environment variables (not committed)
├── firebase.json           # Firebase configuration
├── package.json
└── README.md
```

## Code Organization Justification

### Component Architecture
- **App.jsx**: Single-file component structure for this size application, reducing complexity
- **TaskCard**: Separated component for reusability and cleaner code organization
- **Firebase Services**: Abstracted into dedicated service objects for maintainability

### State Management
- **Local State**: React hooks (useState, useEffect) sufficient for application size
- **Optimistic Updates**: Separate state object for managing pending changes
- **Real-time Listeners**: Firebase onSnapshot for automatic synchronization

### Performance Optimizations
- Cleanup functions in useEffect to prevent memory leaks
- Conditional rendering to minimize re-renders
- Batch writes for atomic multi-document operations
- Debounced search to reduce Firebase queries

## Development Workflow

```bash
# Start development server
npm start

# Run tests
npm test

# Build for production
npm run build

# Deploy to Firebase Hosting
npm run deploy

# Deploy only Cloud Functions
npm run deploy:functions

# View Firebase logs
firebase functions:log
```

## Security Considerations

1. **Authentication Required**: All database operations require authenticated users
2. **Role-Based Access**: Board owners have elevated permissions
3. **Environment Variables**: Sensitive configuration stored in .env file
4. **API Key Restrictions**: Configure Firebase API key restrictions in console

## Performance Characteristics

- **Real-time Updates**: Sub-second synchronization across clients
- **Optimistic UI**: Instant feedback for all user actions
- **Efficient Queries**: Indexed Firestore queries for fast data retrieval
- **Minimal Re-renders**: React memo and useCallback where appropriate
- **Batch Operations**: Multiple writes combined into single transaction

## Current Limitations and Future Enhancements

### Known Limitations

**Email Invitations:**
The current implementation adds collaborators to boards directly without sending email notifications. Users must manually share board access with collaborators.

**Production Enhancement:** Implement Firebase Cloud Functions with email service (SendGrid/Mailgun) to send:
- Email invitations with unique tokens
- Accept/Decline invitation flow
- Token expiration (7 days)
- Email notifications for board activity

### Planned Features

- **File Attachments**: Task-level file uploads using Firebase Storage
- **Calendar View**: Visual timeline for deadline management
- **Recurring Tasks**: Automated task creation on schedules
- **Task Dependencies**: Link tasks with prerequisite relationships
- **Export Functionality**: CSV, PDF, or Excel exports
- **Advanced Analytics**: Charts, graphs, and productivity metrics

## Deployment

### Firebase Hosting

The application is deployed on Firebase Hosting. To deploy:

```bash
npm run build
firebase deploy --only hosting
```

### Alternative Platforms

The application can also be deployed to:
- Vercel
- Netlify
- GitHub Pages (requires additional configuration)

## License
This project is for educational and portfolio purposes.

## Support
For issues or questions, please refer to the Firebase documentation at https://firebase.google.com/docs