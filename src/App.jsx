import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Users, Calendar, CheckCircle2, Circle, Trash2, Edit2, Clock, Bell, LogOut, User, Search, Filter, SortAsc, X, Mail, UserPlus } from 'lucide-react';
import { authService, boardService, taskService } from './firebase-config';
import "./App.css";

const DEADLINE_CHECK_INTERVAL_MS = 60 * 1000;
const HOURS_TO_MS = 1000 * 60 * 60;
const DEADLINE_WARNING_HOURS = 24;
const MAX_NOTIFICATIONS = 10;

export default function StudyCollabApp() {
  // State management
  const [user, setUser] = useState(null);
  const [boards, setBoards] = useState([]);
  const [activeBoard, setActiveBoard] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [activeModal, setActiveModal] = useState(null); // 'auth' | 'invite' | null
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [sortBy, setSortBy] = useState('deadline');
  const [optimisticUpdates, setOptimisticUpdates] = useState({});
  const [notifications, setNotifications] = useState([]);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Listen for auth state changes
  useEffect(() => {
    const unsubscribe = authService.onAuthStateChange((user) => {
      setUser(user);
      if (!user) {
        setBoards([]);
        setActiveBoard(null);
        setTasks([]);
      }
    });

    return () => unsubscribe();
  }, []);

  // Listen to boards for authenticated user
  useEffect(() => {
    if (!user) return;

    const unsubscribe = boardService.subscribeToBoardsList(user.uid, (boards) => {
      setBoards(boards);
      
      // If active board was deleted, clear it
      if (activeBoard && !boards.find(b => b.id === activeBoard.id)) {
        setActiveBoard(null);
      }
    });

    return () => unsubscribe();
  }, [user, activeBoard]);

  // Listen to tasks for active board
  useEffect(() => {
    if (!activeBoard) return;

    const unsubscribe = taskService.subscribeToTasks(activeBoard.id, (tasks) => {
      setTasks(tasks);
      
      // Clear all optimistic updates when real data arrives
      setOptimisticUpdates({});
    });

    return () => unsubscribe();
  }, [activeBoard]);

  // Check for upcoming deadlines
  useEffect(() => {
    const checkDeadlines = () => {
      const now = new Date();
      const upcomingTasks = tasks.filter(task => {
        if (!task.deadline || task.completed) return false;
        const deadline = new Date(task.deadline.seconds * 1000);
        const hoursUntilDeadline = (deadline - now) / HOURS_TO_MS;
        return hoursUntilDeadline > 0 && hoursUntilDeadline <= DEADLINE_WARNING_HOURS;
      });

      if (upcomingTasks.length > 0) {
        addNotification({
          type: 'deadline',
          message: `${upcomingTasks.length} task(s) due within 24 hours`,
          tasks: upcomingTasks
        });
      }
    };

    const interval = setInterval(checkDeadlines, DEADLINE_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [tasks]);

  //Helper Functions
  const addNotification = (notification) => {
    setNotifications(prev => {
      const updated = [...prev, { id: Date.now(), ...notification }];
      return updated.slice(-MAX_NOTIFICATIONS);
    });
  };

  const showError = (message) => {
    setError(message);
    setTimeout(() => setError(''), 5000);
  };

  const validateEmail = (email) => {
    const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return regex.test(email);
  };

  // Authentication

  const handleSignIn = async () => {
    if (!email.trim()) {
      showError('Email address is required');
      return;
    }
    
    if (!validateEmail(email)) {
      showError('Invalid email address format');
      return;
    }

    if (!password || password.length < 6) {
      showError('Password must be at least 6 characters');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      await authService.signIn(email, password);
      setActiveModal(null);
      setEmail('');
      setPassword('');
    } catch (error) {
      showError(error.message || 'Failed to sign in');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignUp = async () => {
    if (!email.trim()) {
      showError('Email address is required');
      return;
    }
    
    if (!validateEmail(email)) {
      showError('Invalid email address format');
      return;
    }

    if (!password || password.length < 6) {
      showError('Password must be at least 6 characters');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const displayName = email.split('@')[0];
      await authService.signUp(email, password, displayName);
      setActiveModal(null);
      setEmail('');
      setPassword('');
      addNotification({
        type: 'success',
        message: 'Account created successfully! Please verify your email.'
      });
    } catch (error) {
      showError(error.message || 'Failed to create account');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await authService.signOut();
    } catch (error) {
      showError('Failed to sign out');
    }
  };

  // Boards
  const createBoard = async (name, description) => {
    if (!name.trim()) {
      showError('Board name is required');
      return;
    }

    setIsLoading(true);
    try {
      const newBoard = await boardService.createBoard(user.uid, {
        name: name.trim(),
        description: description.trim()
      });
      setActiveBoard(newBoard);
      addNotification({
        type: 'success',
        message: `Board "${name}" created successfully`
      });
    } catch (error) {
      showError('Failed to create board');
    } finally {
      setIsLoading(false);
    }
  };

  // Collaboration
  const inviteCollaborator = async () => {
    if (!inviteEmail.trim()) {
      showError('Email address is required');
      return;
    }
    
    if (!validateEmail(inviteEmail)) {
      showError('Invalid email address format');
      return;
    }

    if (activeBoard.members.some(m => m.email === inviteEmail)) {
      showError('User is already a member of this board');
      return;
    }

    setIsLoading(true);
    try {
      await boardService.inviteMember(activeBoard.id, inviteEmail);
      setInviteEmail('');
      setActiveModal(null);
      addNotification({
        type: 'success',
        message: `Invited ${inviteEmail} to collaborate`
      });
    } catch (error) {
      showError('Failed to send invitation');
    } finally {
      setIsLoading(false);
    }
  };

  // Tasks
  const addTask = async (title, description, deadline, assignedTo) => {
    if (!title.trim()) {
      showError('Task title is required');
      return;
    }

    if (!activeBoard) return;

    const tempId = `temp_${Date.now()}`;
    const newTask = {
      id: tempId,
      title: title.trim(),
      description: description.trim(),
      deadline,
      assignedTo,
      completed: false,
      createdBy: user.uid
    };

    setOptimisticUpdates(prev => ({ ...prev, [tempId]: newTask }));
    
    try {
      await taskService.createTask(activeBoard.id, user.uid, {
        title: title.trim(),
        description: description.trim(),
        deadline,
        assignedTo
      });
    } catch (error) {
      showError('Failed to create task');
      // Remove  update on error
      setOptimisticUpdates(prev => {
        const updated = { ...prev };
        delete updated[tempId];
        return updated;
      });
    }
  };

  const updateTask = async (taskId, updates) => {
    setOptimisticUpdates(prev => ({
      ...prev,
      [taskId]: { ...tasks.find(t => t.id === taskId), ...updates }
    }));

    try {
      await taskService.updateTask(activeBoard.id, taskId, updates);
    } catch (error) {
      showError('Failed to update task');
      setOptimisticUpdates(prev => {
        const updated = { ...prev };
        delete updated[taskId];
        return updated;
      });
    }
  };

  const deleteTask = async (taskId) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;

    try {
      await taskService.deleteTask(activeBoard.id, taskId, task.completed);
    } catch (error) {
      showError('Failed to delete task');
    }
  };

  const toggleTaskComplete = async (taskId) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task) return;
    
    try {
      await taskService.toggleTaskComplete(activeBoard.id, taskId, task.completed);
    } catch (error) {
      showError('Failed to update task status');
    }
  };

  // Task Filtering

  const getDisplayTasks = useMemo(() => {
    const mergedTasks = tasks.map(task => ({
      ...task,
      ...(optimisticUpdates[task.id] || {})
    }));

    Object.values(optimisticUpdates).forEach(optimisticTask => {
      if (!mergedTasks.find(t => t.id === optimisticTask.id)) {
        mergedTasks.push(optimisticTask);
      }
    });

    return mergedTasks;
  }, [tasks, optimisticUpdates]);

  const getFilteredTasks = useMemo(() => {
    let filtered = [...getDisplayTasks];

    // Apply search
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(task =>
        task.title.toLowerCase().includes(query) ||
        (task.description && task.description.toLowerCase().includes(query))
      );
    }

    if (filterStatus === 'active') {
      filtered = filtered.filter(task => !task.completed);
    } else if (filterStatus === 'completed') {
      filtered = filtered.filter(task => task.completed);
    }

    // Apply sorting
    filtered.sort((a, b) => {
      if (sortBy === 'deadline') {
        if (!a.deadline) return 1;
        if (!b.deadline) return -1;
        const aTime = a.deadline.seconds || new Date(a.deadline).getTime() / 1000;
        const bTime = b.deadline.seconds || new Date(b.deadline).getTime() / 1000;
        return aTime - bTime;
      } else if (sortBy === 'created') {
        const aTime = a.createdAt?.seconds || 0;
        const bTime = b.createdAt?.seconds || 0;
        return bTime - aTime;
      } else if (sortBy === 'title') {
        return a.title.localeCompare(b.title);
      }
      return 0;
    });

    return filtered;
  }, [getDisplayTasks, searchQuery, filterStatus, sortBy]);

  const getProgress = useMemo(() => {
    if (getDisplayTasks.length === 0) return 0;
    const completed = getDisplayTasks.filter(t => t.completed).length;
    return Math.round((completed / getDisplayTasks.length) * 100);
  }, [getDisplayTasks]);

  // Render Authentication

  if (!user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full animate-slide-up">
          <div className="glass-card rounded-3xl p-10 shadow-2xl">
            <div className="text-center mb-8">
              <div className="inline-block animate-float mb-6">
                <div className="w-20 h-20 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-2xl flex items-center justify-center shadow-lg">
                  <Users className="w-10 h-10 text-white" />
                </div>
              </div>
              <h1 className="text-4xl font-black text-white mb-3" style={{ fontFamily: "'Playfair Display', serif" }}>
                StudySync
              </h1>
              <p className="text-slate-400 text-sm">
                Collaborative task boards for focused learning
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-lg">
                <p className="text-red-400 text-sm">{error}</p>
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-slate-300 text-xs font-bold mb-2 uppercase tracking-wider">
                  Email Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSignIn()}
                  placeholder="your.email@example.com"
                  className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
                  disabled={isLoading}
                />
              </div>

              <div>
                <label className="block text-slate-300 text-xs font-bold mb-2 uppercase tracking-wider">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && handleSignIn()}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
                  disabled={isLoading}
                />
              </div>

              <div className="flex space-x-3">
                <button
                  onClick={handleSignIn}
                  disabled={isLoading}
                  className="flex-1 btn-primary text-white font-bold py-3 px-6 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoading ? 'Signing in...' : 'Sign In'}
                </button>
                <button
                  onClick={handleSignUp}
                  disabled={isLoading}
                  className="flex-1 bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 px-6 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isLoading ? 'Creating...' : 'Sign Up'}
                </button>
              </div>
            </div>

            <div className="mt-8 pt-8 border-t border-slate-700/50">
              <div className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <div className="text-2xl font-bold text-indigo-400">Real-time</div>
                  <div className="text-xs text-slate-500 mt-1">Sync</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-purple-400">Secure</div>
                  <div className="text-xs text-slate-500 mt-1">Firebase</div>
                </div>
                <div>
                  <div className="text-2xl font-bold text-pink-400">Team</div>
                  <div className="text-xs text-slate-500 mt-1">Collab</div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 text-center text-slate-500 text-xs">
            <p>Built with React and Firebase</p>
          </div>
        </div>
      </div>
    );
  }

  // Render Application

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950">
      {/* Header */}
      <header className="glass-card border-b border-slate-800/50 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-4">
              <div className="w-10 h-10 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl flex items-center justify-center">
                <Users className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-black text-white" style={{ fontFamily: "'Playfair Display', serif" }}>
                  StudySync
                </h1>
                {activeBoard && (
                  <p className="text-xs text-slate-400">{activeBoard.name}</p>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-3">
              {activeBoard && (
                <button
                  onClick={() => setActiveModal('invite')}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg flex items-center space-x-2 transition-colors"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Invite</span>
                </button>
              )}

              <button
                onClick={handleSignOut}
                className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
                title="Sign out"
              >
                <LogOut className="w-5 h-5 text-slate-400" />
              </button>

              <div className="flex items-center space-x-2 px-3 py-2 bg-slate-800/50 rounded-lg">
                <User className="w-4 h-4 text-slate-400" />
                <span className="text-sm text-slate-300">{user.email}</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Error notification */}
      {error && (
        <div className="fixed top-20 right-6 z-50 max-w-sm">
          <div className="notification glass-card rounded-xl p-4 shadow-lg border border-red-500/30 bg-red-500/10">
            <div className="flex items-start justify-between">
              <p className="text-red-400 text-sm">{error}</p>
              <button
                onClick={() => setError('')}
                className="text-red-400 hover:text-red-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Notifications */}
      <div className="fixed top-20 right-6 z-50 space-y-2 max-w-sm">
        {notifications.map(notif => (
          <div
            key={notif.id}
            className="notification glass-card rounded-xl p-4 shadow-lg border border-indigo-500/30"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-start space-x-3">
                <Bell className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-white text-sm font-semibold">{notif.message}</p>
                  {notif.tasks && (
                    <div className="mt-2 space-y-1">
                      {notif.tasks.slice(0, 3).map(task => (
                        <p key={task.id} className="text-xs text-slate-400">
                          • {task.title}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <button
                onClick={() => setNotifications(prev => prev.filter(n => n.id !== notif.id))}
                className="text-slate-500 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="max-w-7xl mx-auto px-6 py-8">
        <div className="grid grid-cols-12 gap-6">
          {/* Sidebar - Boards List */}
          <div className="col-span-3">
            <div className="glass-card rounded-2xl p-6 sticky top-24">
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-lg font-bold text-white">Study Plans</h2>
                <button
                  onClick={() => {
                    const name = prompt('Board name:');
                    const description = prompt('Description (optional):') || '';
                    if (name) createBoard(name, description);
                  }}
                  className="p-2 bg-indigo-600 hover:bg-indigo-700 rounded-lg transition-colors"
                  title="Create new board"
                >
                  <Plus className="w-4 h-4 text-white" />
                </button>
              </div>

              <div className="space-y-2">
                {boards.length === 0 ? (
                  <div className="text-center py-8">
                    <Calendar className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                    <p className="text-slate-500 text-sm">No boards yet</p>
                    <p className="text-slate-600 text-xs mt-1">Create one to get started</p>
                  </div>
                ) : (
                  boards.map(board => (
                    <button
                      key={board.id}
                      onClick={() => setActiveBoard(board)}
                      className={`board-card w-full text-left p-4 rounded-xl transition-all ${
                        activeBoard?.id === board.id
                          ? 'bg-indigo-600/20 border-2 border-indigo-500'
                          : 'glass-card border border-slate-700/30 hover:border-slate-600'
                      }`}
                    >
                      <h3 className="font-semibold text-white text-sm mb-1">{board.name}</h3>
                      {board.description && (
                        <p className="text-xs text-slate-400 line-clamp-2">{board.description}</p>
                      )}
                      <div className="flex items-center space-x-2 mt-2">
                        <Users className="w-3 h-3 text-slate-500" />
                        <span className="text-xs text-slate-500">{board.members?.length || 0} members</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Main Content - Tasks */}
          <div className="col-span-9">
            {activeBoard ? (
              <>
                {/* Board Header */}
                <div className="glass-card rounded-2xl p-6 mb-6">
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <h2 className="text-2xl font-black text-white mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
                        {activeBoard.name}
                      </h2>
                      {activeBoard.description && (
                        <p className="text-slate-400 text-sm">{activeBoard.description}</p>
                      )}
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="mb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm text-slate-400">Progress</span>
                      <span className="text-sm font-bold text-white">{getProgress}%</span>
                    </div>
                    <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="progress-bar h-full bg-gradient-to-r from-indigo-500 to-purple-600 rounded-full"
                        style={{ width: `${getProgress}%` }}
                      />
                    </div>
                  </div>

                  {/* Task Stats */}
                  <div className="grid grid-cols-3 gap-4">
                    <div className="text-center p-3 bg-slate-800/30 rounded-lg">
                      <div className="text-xl font-bold text-white">{getDisplayTasks.length}</div>
                      <div className="text-xs text-slate-500">Total Tasks</div>
                    </div>
                    <div className="text-center p-3 bg-slate-800/30 rounded-lg">
                      <div className="text-xl font-bold text-green-400">
                        {getDisplayTasks.filter(t => t.completed).length}
                      </div>
                      <div className="text-xs text-slate-500">Completed</div>
                    </div>
                    <div className="text-center p-3 bg-slate-800/30 rounded-lg">
                      <div className="text-xl font-bold text-yellow-400">
                        {getDisplayTasks.filter(t => !t.completed).length}
                      </div>
                      <div className="text-xs text-slate-500">Active</div>
                    </div>
                  </div>
                </div>

                {/* Search and Filters */}
                <div className="glass-card rounded-2xl p-6 mb-6">
                  <div className="grid grid-cols-12 gap-4">
                    <div className="col-span-6">
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search tasks..."
                          className="w-full pl-10 pr-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
                        />
                      </div>
                    </div>

                    <div className="col-span-3">
                      <div className="relative">
                        <Filter className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                        <select
                          value={filterStatus}
                          onChange={(e) => setFilterStatus(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white appearance-none cursor-pointer"
                        >
                          <option value="all">All Tasks</option>
                          <option value="active">Active</option>
                          <option value="completed">Completed</option>
                        </select>
                      </div>
                    </div>

                    <div className="col-span-3">
                      <div className="relative">
                        <SortAsc className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                        <select
                          value={sortBy}
                          onChange={(e) => setSortBy(e.target.value)}
                          className="w-full pl-10 pr-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white appearance-none cursor-pointer"
                        >
                          <option value="deadline">Sort by Deadline</option>
                          <option value="created">Sort by Created</option>
                          <option value="title">Sort by Title</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Add Task Form */}
                <div className="glass-card rounded-2xl p-6 mb-6">
                  <h3 className="text-lg font-bold text-white mb-4">Add New Task</h3>
                  <CreateTaskForm onSubmit={addTask} members={activeBoard.members} />
                </div>

                {/* Tasks List */}
                <div className="space-y-3">
                  {getFilteredTasks.length === 0 ? (
                    <div className="glass-card rounded-2xl p-12 text-center">
                      <CheckCircle2 className="w-16 h-16 text-slate-600 mx-auto mb-4" />
                      <p className="text-slate-400 text-lg font-semibold">No tasks found</p>
                      <p className="text-slate-500 text-sm mt-2">
                        {searchQuery ? 'Try a different search term' : 'Create a new task to get started'}
                      </p>
                    </div>
                  ) : (
                    getFilteredTasks.map(task => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        onToggleComplete={toggleTaskComplete}
                        onUpdate={updateTask}
                        onDelete={deleteTask}
                        isOptimistic={!!optimisticUpdates[task.id]}
                      />
                    ))
                  )}
                </div>
              </>
            ) : (
              <div className="glass-card rounded-2xl p-12 text-center">
                <Calendar className="w-20 h-20 text-slate-600 mx-auto mb-6" />
                <h3 className="text-2xl font-bold text-white mb-3">Select a Board</h3>
                <p className="text-slate-400 mb-6">
                  Choose a study plan from the sidebar or create a new one to get started
                </p>
                <button
                  onClick={() => {
                    const name = prompt('Board name:');
                    const description = prompt('Description (optional):') || '';
                    if (name) createBoard(name, description);
                  }}
                  className="btn-primary text-white font-semibold px-6 py-3 rounded-xl inline-flex items-center space-x-2"
                >
                  <Plus className="w-5 h-5" />
                  <span>Create New Board</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Invite Modal */}
      {activeModal === 'invite' && (
        <div className="modal-backdrop fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-6">
          <div className="glass-card rounded-2xl p-8 max-w-md w-full shadow-2xl border border-slate-700">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-xl font-bold text-white">Invite Collaborator</h3>
              <button
                onClick={() => setActiveModal(null)}
                className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-slate-300 text-sm font-semibold mb-2">
                  Email Address
                </label>
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  onKeyPress={(e) => e.key === 'Enter' && inviteCollaborator()}
                  placeholder="colleague@example.com"
                  className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
                  disabled={isLoading}
                />
              </div>

              <div className="glass-card rounded-xl p-4 bg-indigo-500/10 border border-indigo-500/30">
                <div className="flex items-start space-x-3">
                  <Mail className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm text-indigo-300 font-semibold">Email Invitation</p>
                    <p className="text-xs text-slate-400 mt-1">
                      They'll receive an invitation to join this board
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex space-x-3">
                <button
                  onClick={() => setActiveModal(null)}
                  className="flex-1 px-4 py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl transition-colors"
                  disabled={isLoading}
                >
                  Cancel
                </button>
                <button
                  onClick={inviteCollaborator}
                  className="flex-1 btn-primary text-white font-semibold px-4 py-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isLoading}
                >
                  {isLoading ? 'Sending...' : 'Send Invite'}
                </button>
              </div>
            </div>

            {activeBoard && (
              <div className="mt-6 pt-6 border-t border-slate-700">
                <p className="text-sm font-semibold text-slate-300 mb-3">Current Members</p>
                <div className="space-y-2">
                  {activeBoard.members.map((member, idx) => (
                    <div
                      key={idx}
                      className="flex items-center space-x-3 p-3 bg-slate-800/30 rounded-lg"
                    >
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center">
                        <span className="text-xs text-white font-bold">
                          {member.email[0].toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1">
                        <p className="text-sm text-white">{member.email}</p>
                        <p className="text-xs text-slate-500 capitalize">{member.role}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Task Form

function CreateTaskForm({ onSubmit, members }) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [assignedTo, setAssignedTo] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;

    onSubmit(
      title,
      description,
      deadline ? new Date(deadline) : null,
      assignedTo
    );

    setTitle('');
    setDescription('');
    setDeadline('');
    setAssignedTo('');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Task title..."
          className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
          required
        />
      </div>

      <div>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Description (optional)..."
          rows={3}
          className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white placeholder-slate-500"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <input
            type="datetime-local"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white"
          />
        </div>

        <div>
          <select
            value={assignedTo}
            onChange={(e) => setAssignedTo(e.target.value)}
            className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700 rounded-xl text-white appearance-none cursor-pointer"
          >
            <option value="">Assign to...</option>
            {members.map((member, idx) => (
              <option key={idx} value={member.email}>
                {member.email}
              </option>
            ))}
          </select>
        </div>
      </div>

      <button
        type="submit"
        className="w-full btn-primary text-white font-semibold py-3 rounded-xl flex items-center justify-center space-x-2"
      >
        <Plus className="w-5 h-5" />
        <span>Add Task</span>
      </button>
    </form>
  );
}

// Task Card

function TaskCard({ task, onToggleComplete, onUpdate, onDelete, isOptimistic }) {
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title);
  const [editDescription, setEditDescription] = useState(task.description || '');

  const handleSave = () => {
    if (!editTitle.trim()) return;
    
    onUpdate(task.id, {
      title: editTitle.trim(),
      description: editDescription.trim()
    });
    setIsEditing(false);
  };

  const getDeadlineDate = () => {
    if (!task.deadline) return null;
    if (task.deadline.seconds) {
      return new Date(task.deadline.seconds * 1000);
    }
    return new Date(task.deadline);
  };

  const deadlineDate = getDeadlineDate();
  const isOverdue = deadlineDate && deadlineDate < new Date() && !task.completed;
  const isDueSoon = deadlineDate && (deadlineDate - new Date()) < 24 * 60 * 60 * 1000 && !task.completed;

  return (
    <div className={`task-card glass-card rounded-xl p-5 border ${
      task.completed
        ? 'border-slate-700/30 opacity-60'
        : isOverdue
        ? 'border-red-500/30'
        : isDueSoon
        ? 'border-yellow-500/30'
        : 'border-slate-700/30'
    } ${isOptimistic ? 'opacity-70' : ''}`}>
      {isEditing ? (
        <div className="space-y-3">
          <input
            type="text"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            className="w-full px-3 py-2 bg-slate-900/50 border border-slate-700 rounded-lg text-white"
          />
          <textarea
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            rows={3}
            className="w-full px-3 py-2 bg-slate-900/50 border border-slate-700 rounded-lg text-white"
            placeholder="Description..."
          />
          <div className="flex space-x-2">
            <button
              onClick={handleSave}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold rounded-lg"
            >
              Save
            </button>
            <button
              onClick={() => {
                setIsEditing(false);
                setEditTitle(task.title);
                setEditDescription(task.description || '');
              }}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold rounded-lg"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex items-start space-x-4">
          <button
            onClick={() => onToggleComplete(task.id)}
            className="mt-1 flex-shrink-0"
          >
            {task.completed ? (
              <CheckCircle2 className="w-6 h-6 text-green-500" />
            ) : (
              <Circle className="w-6 h-6 text-slate-600 hover:text-slate-400" />
            )}
          </button>

          <div className="flex-1 min-w-0">
            <h4 className={`font-semibold ${task.completed ? 'line-through text-slate-500' : 'text-white'}`}>
              {task.title}
            </h4>
            {task.description && (
              <p className="text-sm text-slate-400 mt-1">{task.description}</p>
            )}

            <div className="flex items-center space-x-4 mt-3">
              {deadlineDate && (
                <div className={`flex items-center space-x-1 text-xs ${
                  isOverdue ? 'text-red-400' : isDueSoon ? 'text-yellow-400' : 'text-slate-500'
                }`}>
                  <Clock className="w-4 h-4" />
                  <span>{deadlineDate.toLocaleDateString()}</span>
                </div>
              )}

              {task.assignedTo && (
                <div className="flex items-center space-x-1 text-xs text-slate-500">
                  <User className="w-4 h-4" />
                  <span>{task.assignedTo}</span>
                </div>
              )}

              {isOptimistic && (
                <span className="text-xs text-slate-600 italic">Saving...</span>
              )}
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setIsEditing(true)}
              className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <Edit2 className="w-4 h-4 text-slate-500" />
            </button>
            <button
              onClick={() => onDelete(task.id)}
              className="p-2 hover:bg-red-900/30 rounded-lg transition-colors"
            >
              <Trash2 className="w-4 h-4 text-red-400" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}