// firebase-config.js
// Firebase configuration for production use

import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  sendEmailVerification,
  updateProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
  increment,
  writeBatch
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_FIREBASE_APP_ID,
  measurementId: process.env.REACT_APP_FIREBASE_MEASUREMENT_ID
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Ensure user document exists (call this after any sign-in)
async function ensureUserDocument(user) {
  try {
    const userDocRef = doc(db, 'users', user.uid);
    const userDoc = await getDoc(userDocRef);
    
    if (!userDoc.exists()) {
      console.log('Creating user document for:', user.email);
      await setDoc(userDocRef, {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || user.email.split('@')[0],
        photoURL: user.photoURL || null,
        createdAt: serverTimestamp(),
        emailVerified: user.emailVerified,
        boardIds: []
      });
      console.log('User document created successfully');
    } else {
      console.log('User document already exists');
    }
  } catch (error) {
    console.error('Error ensuring user document:', error);
    throw error;
  }
}

// Authentication
export const authService = {
  // Sign up with email and password
  signUp: async (email, password, displayName) => {
    try {
      console.log('Starting sign up for:', email);
      const userCredential = await createUserWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;
      
      console.log('User created in Auth, updating profile...');
      // Update profile with display name
      await updateProfile(user, { displayName });
      
      console.log('Creating user document in Firestore...');
      // Create user document in Firestore
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        email: user.email,
        displayName: displayName,
        createdAt: serverTimestamp(),
        emailVerified: false,
        boardIds: []
      });
      
      console.log('Sending verification email...');
      // Send verification email
      try {
        await sendEmailVerification(user);
      } catch (emailError) {
        console.warn('Could not send verification email:', emailError);
        // Don't throw - email verification is optional
      }
      
      console.log('Sign up complete');
      return user;
    } catch (error) {
      console.error('Sign up error:', error);
      throw new Error(handleFirebaseError(error));
    }
  },

  // Sign in with email and password
  signIn: async (email, password) => {
    try {
      console.log('Signing in:', email);
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;
      
      console.log('Sign in successful, ensuring user document exists...');
      // Ensure user document exists (in case it was created before this code)
      await ensureUserDocument(user);
      
      return user;
    } catch (error) {
      console.error('Sign in error:', error);
      throw new Error(handleFirebaseError(error));
    }
  },

  // Sign out
  signOut: async () => {
    try {
      await firebaseSignOut(auth);
    } catch (error) {
      console.error('Sign out error:', error);
      throw new Error(handleFirebaseError(error));
    }
  },

  // Listen to auth state changes
  onAuthStateChange: (callback) => {
    return onAuthStateChanged(auth, async (user) => {
      if (user) {
        console.log('Auth state changed: user signed in');
        // Ensure user document exists whenever auth state changes
        try {
          await ensureUserDocument(user);
        } catch (error) {
          console.error('Error in auth state change:', error);
        }
      } else {
        console.log('Auth state changed: user signed out');
      }
      callback(user);
    });
  },

  // Get current user
  getCurrentUser: () => {
    return auth.currentUser;
  }
};

// Board Functions

export const boardService = {
  // Create a new board
  createBoard: async (userId, boardData) => {
    try {
      console.log('Creating board for user:', userId);
      console.log('Board data:', boardData);
      
      // Verify user document exists first
      const userDocRef = doc(db, 'users', userId);
      const userDoc = await getDoc(userDocRef);
      
      if (!userDoc.exists()) {
        console.error('User document does not exist!');
        throw new Error('User profile not found. Please try signing out and back in.');
      }
      
      const boardId = `board_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const newBoard = {
        id: boardId,
        name: boardData.name,
        description: boardData.description || '',
        createdBy: userId,
        members: [{
          uid: userId,
          email: auth.currentUser.email,
          displayName: auth.currentUser.displayName || auth.currentUser.email.split('@')[0],
          role: 'owner',
          joinedAt: new Date().toISOString() // Can't use serverTimestamp() inside arrays
        }],
        memberIds: [userId], // For efficient querying
        createdAt: serverTimestamp(),
        lastModified: serverTimestamp(),
        taskCount: 0,
        completedCount: 0
      };

      console.log('Creating board document...');
      // Use batch write for atomicity
      const batch = writeBatch(db);
      
      // Create board document
      batch.set(doc(db, 'boards', boardId), newBoard);
      
      // Add board ID to user's boardIds array
      batch.update(userDocRef, {
        boardIds: arrayUnion(boardId)
      });
      
      await batch.commit();
      
      console.log('Board created successfully:', boardId);
      return newBoard;
    } catch (error) {
      console.error('Create board error:', error);
      console.error('Error code:', error.code);
      console.error('Error message:', error.message);
      throw new Error(error.message || 'Failed to create board');
    }
  },

  // Get all boards for a user
  getUserBoards: async (userId) => {
    try {
      const q = query(
        collection(db, 'boards'),
        where('memberIds', 'array-contains', userId)
      );
      
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error('Get user boards error:', error);
      throw new Error('Failed to fetch boards');
    }
  },

  // Listen to boards in real-time
  subscribeToBoardsList: (userId, callback) => {
    const q = query(
      collection(db, 'boards'),
      where('memberIds', 'array-contains', userId)
    );
    
    return onSnapshot(q, 
      (snapshot) => {
        const boards = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        callback(boards);
      },
      (error) => {
        console.error('Boards subscription error:', error);
      }
    );
  },

  // Get a specific board
  getBoard: async (boardId) => {
    try {
      const boardDoc = await getDoc(doc(db, 'boards', boardId));
      if (boardDoc.exists()) {
        return {
          id: boardDoc.id,
          ...boardDoc.data()
        };
      }
      return null;
    } catch (error) {
      console.error('Get board error:', error);
      throw new Error('Failed to fetch board');
    }
  },

  // Update board
  updateBoard: async (boardId, updates) => {
    try {
      await updateDoc(doc(db, 'boards', boardId), {
        ...updates,
        lastModified: serverTimestamp()
      });
    } catch (error) {
      console.error('Update board error:', error);
      throw new Error('Failed to update board');
    }
  },

  // Delete board
  deleteBoard: async (boardId, userId) => {
    try {
      const batch = writeBatch(db);
      
      // Delete all tasks
      const tasksSnapshot = await getDocs(collection(db, 'boards', boardId, 'tasks'));
      tasksSnapshot.docs.forEach(taskDoc => {
        batch.delete(taskDoc.ref);
      });
      
      // Delete board
      batch.delete(doc(db, 'boards', boardId));
      
      // Remove board ID from user's boardIds
      batch.update(doc(db, 'users', userId), {
        boardIds: arrayRemove(boardId)
      });
      
      await batch.commit();
    } catch (error) {
      console.error('Delete board error:', error);
      throw new Error('Failed to delete board');
    }
  },

  // Invite member to board
  inviteMember: async (boardId, memberEmail) => {
    try {
      // In a production app, you would:
      // 1. Look up user by email
      // 2. Send them an email invitation
      // 3. Add them to a pending invitations collection
      // For now, we'll add them directly
      
      const board = await boardService.getBoard(boardId);
      if (!board) throw new Error('Board not found');
      
      // Check if already a member
      if (board.members.some(m => m.email === memberEmail)) {
        throw new Error('User is already a member');
      }
      
      const newMember = {
        uid: `pending_${Date.now()}`, // Temporary ID until they accept
        email: memberEmail,
        displayName: memberEmail.split('@')[0],
        role: 'editor',
        joinedAt: new Date().toISOString() // Can't use serverTimestamp() inside arrays
      };
      
      await updateDoc(doc(db, 'boards', boardId), {
        members: arrayUnion(newMember),
        lastModified: serverTimestamp()
      });
      
      // In production, send email invitation here
      
    } catch (error) {
      console.error('Invite member error:', error);
      throw new Error(error.message || 'Failed to invite member');
    }
  },

  // Remove member from board
  removeMember: async (boardId, memberId) => {
    try {
      const board = await boardService.getBoard(boardId);
      if (!board) throw new Error('Board not found');
      
      const updatedMembers = board.members.filter(m => m.uid !== memberId);
      const updatedMemberIds = board.memberIds.filter(id => id !== memberId);
      
      await updateDoc(doc(db, 'boards', boardId), {
        members: updatedMembers,
        memberIds: updatedMemberIds,
        lastModified: serverTimestamp()
      });
      
      // Remove board from user's boardIds
      await updateDoc(doc(db, 'users', memberId), {
        boardIds: arrayRemove(boardId)
      });
    } catch (error) {
      console.error('Remove member error:', error);
      throw new Error('Failed to remove member');
    }
  }
};

export const taskService = {
  // Create a new task
  createTask: async (boardId, userId, taskData) => {
    try {
      const taskId = `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const newTask = {
        id: taskId,
        title: taskData.title,
        description: taskData.description || '',
        deadline: taskData.deadline || null,
        assignedTo: taskData.assignedTo || '',
        priority: taskData.priority || 'medium',
        tags: taskData.tags || [],
        completed: false,
        createdBy: userId,
        createdAt: serverTimestamp(),
        lastModified: serverTimestamp(),
        completedAt: null,
        completedBy: null
      };

      const batch = writeBatch(db);
      
      // Create task document
      batch.set(doc(db, 'boards', boardId, 'tasks', taskId), newTask);
      
      // Increment task count
      batch.update(doc(db, 'boards', boardId), {
        taskCount: increment(1),
        lastModified: serverTimestamp()
      });
      
      await batch.commit();
      
      return newTask;
    } catch (error) {
      console.error('Create task error:', error);
      throw new Error('Failed to create task');
    }
  },

  // Get all tasks for a board
  getBoardTasks: async (boardId) => {
    try {
      const q = query(
        collection(db, 'boards', boardId, 'tasks'),
        orderBy('createdAt', 'desc')
      );
      
      const snapshot = await getDocs(q);
      return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
    } catch (error) {
      console.error('Get board tasks error:', error);
      throw new Error('Failed to fetch tasks');
    }
  },

  // Listen to tasks in real-time
  subscribeToTasks: (boardId, callback) => {
    const q = query(
      collection(db, 'boards', boardId, 'tasks'),
      orderBy('createdAt', 'desc')
    );
    
    return onSnapshot(q, 
      (snapshot) => {
        const tasks = snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));
        callback(tasks);
      },
      (error) => {
        console.error('Tasks subscription error:', error);
      }
    );
  },

  // Update task
  updateTask: async (boardId, taskId, updates) => {
    try {
      await updateDoc(doc(db, 'boards', boardId, 'tasks', taskId), {
        ...updates,
        lastModified: serverTimestamp()
      });
      
      // Update board's lastModified
      await updateDoc(doc(db, 'boards', boardId), {
        lastModified: serverTimestamp()
      });
    } catch (error) {
      console.error('Update task error:', error);
      throw new Error('Failed to update task');
    }
  },

  // Toggle task completion
  toggleTaskComplete: async (boardId, taskId, currentStatus) => {
    try {
      const batch = writeBatch(db);
      
      // Update task
      batch.update(doc(db, 'boards', boardId, 'tasks', taskId), {
        completed: !currentStatus,
        completedAt: !currentStatus ? serverTimestamp() : null,
        completedBy: !currentStatus ? auth.currentUser.uid : null,
        lastModified: serverTimestamp()
      });
      
      // Update board counts
      batch.update(doc(db, 'boards', boardId), {
        completedCount: increment(!currentStatus ? 1 : -1),
        lastModified: serverTimestamp()
      });
      
      await batch.commit();
    } catch (error) {
      console.error('Toggle task complete error:', error);
      throw new Error('Failed to toggle task completion');
    }
  },

  // Delete task
  deleteTask: async (boardId, taskId, isCompleted) => {
    try {
      const batch = writeBatch(db);
      
      // Delete task
      batch.delete(doc(db, 'boards', boardId, 'tasks', taskId));
      
      // Update board counts
      batch.update(doc(db, 'boards', boardId), {
        taskCount: increment(-1),
        completedCount: increment(isCompleted ? -1 : 0),
        lastModified: serverTimestamp()
      });
      
      await batch.commit();
    } catch (error) {
      console.error('Delete task error:', error);
      throw new Error('Failed to delete task');
    }
  },

  // Bulk update tasks
  bulkUpdateTasks: async (boardId, taskIds, updates) => {
    try {
      const batch = writeBatch(db);
      
      taskIds.forEach(taskId => {
        batch.update(doc(db, 'boards', boardId, 'tasks', taskId), {
          ...updates,
          lastModified: serverTimestamp()
        });
      });
      
      batch.update(doc(db, 'boards', boardId), {
        lastModified: serverTimestamp()
      });
      
      await batch.commit();
    } catch (error) {
      console.error('Bulk update tasks error:', error);
      throw new Error('Failed to bulk update tasks');
    }
  }
};

// Error Handling

export const handleFirebaseError = (error) => {
  switch (error.code) {
    case 'auth/email-already-in-use':
      return 'This email is already registered. Please sign in instead.';
    case 'auth/invalid-email':
      return 'Invalid email address.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/user-not-found':
      return 'No account found with this email.';
    case 'auth/wrong-password':
      return 'Incorrect password.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please try again later.';
    case 'permission-denied':
      return 'You don\'t have permission to perform this action.';
    case 'not-found':
      return 'The requested resource was not found.';
    case 'already-exists':
      return 'This resource already exists.';
    case 'unavailable':
      return 'Service temporarily unavailable. Please try again.';
    default:
      return error.message || 'An unexpected error occurred.';
  }
};

// Export initialized services
export { auth, db };
export default app;