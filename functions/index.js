// functions/index.js
// Firebase Cloud Functions for StudySync
// Deploy with: firebase deploy --only functions

const functions = require('firebase-functions');
const admin = require('firebase-admin');
const nodemailer = require('nodemailer');

admin.initializeApp();

// ============================================================================
// EMAIL CONFIGURATION
// ============================================================================

// Configure email transporter
// Option 1: Gmail (for development/testing)
// NOTE: Enable "Less secure app access" or use App Passwords
const gmailTransporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: functions.config().email.user,
    pass: functions.config().email.password
  }
});

// Option 2: SendGrid (recommended for production)
// const sgMail = require('@sendgrid/mail');
// sgMail.setApiKey(functions.config().sendgrid.key);

// Option 3: Mailgun
// const mailgun = require('mailgun-js');
// const mg = mailgun({
//   apiKey: functions.config().mailgun.key,
//   domain: functions.config().mailgun.domain
// });

// ============================================================================
// SCHEDULED FUNCTIONS
// ============================================================================

/**
 * Send daily deadline reminders at 9 AM
 * Schedule: Every day at 9:00 AM (timezone configurable)
 */
exports.sendDailyDeadlineReminders = functions.pubsub
  .schedule('0 9 * * *')
  .timeZone('America/New_York') // Change to your timezone
  .onRun(async (context) => {
    const db = admin.firestore();
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    
    console.log('Starting daily deadline reminders...');
    
    try {
      // Get all boards
      const boardsSnapshot = await db.collection('boards').get();
      
      for (const boardDoc of boardsSnapshot.docs) {
        const board = boardDoc.data();
        
        // Get tasks due within the next 24 hours
        const tasksSnapshot = await boardDoc.ref.collection('tasks')
          .where('completed', '==', false)
          .get();
        
        const upcomingTasks = tasksSnapshot.docs
          .map(doc => doc.data())
          .filter(task => {
            if (!task.deadline) return false;
            const deadline = task.deadline.toDate();
            return deadline >= now && deadline <= tomorrow;
          });
        
        if (upcomingTasks.length === 0) continue;
        
        console.log(`Board ${board.name}: ${upcomingTasks.length} upcoming tasks`);
        
        // Send email to each board member
        for (const member of board.members) {
          try {
            await sendDeadlineReminderEmail(member.email, board, upcomingTasks);
            console.log(`Sent reminder to ${member.email}`);
          } catch (emailError) {
            console.error(`Failed to send email to ${member.email}:`, emailError);
          }
        }
      }
      
      console.log('Daily deadline reminders completed');
      return null;
    } catch (error) {
      console.error('Error in daily deadline reminders:', error);
      throw error;
    }
  });

/**
 * Send weekly summary reports on Sunday at 6 PM
 */
exports.sendWeeklySummary = functions.pubsub
  .schedule('0 18 * * 0') // Sunday at 6 PM
  .timeZone('America/New_York')
  .onRun(async (context) => {
    const db = admin.firestore();
    const now = new Date();
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    
    console.log('Starting weekly summary reports...');
    
    try {
      const boardsSnapshot = await db.collection('boards').get();
      
      for (const boardDoc of boardsSnapshot.docs) {
        const board = boardDoc.data();
        const tasksSnapshot = await boardDoc.ref.collection('tasks').get();
        const tasks = tasksSnapshot.docs.map(doc => doc.data());
        
        // Calculate statistics
        const stats = {
          totalTasks: tasks.length,
          completedThisWeek: tasks.filter(t => 
            t.completed && t.completedAt && t.completedAt.toDate() >= oneWeekAgo
          ).length,
          createdThisWeek: tasks.filter(t => 
            t.createdAt && t.createdAt.toDate() >= oneWeekAgo
          ).length,
          overdue: tasks.filter(t => 
            !t.completed && t.deadline && t.deadline.toDate() < now
          ).length
        };
        
        // Send summary to each member
        for (const member of board.members) {
          try {
            await sendWeeklySummaryEmail(member.email, board, stats);
            console.log(`Sent weekly summary to ${member.email}`);
          } catch (emailError) {
            console.error(`Failed to send summary to ${member.email}:`, emailError);
          }
        }
      }
      
      console.log('Weekly summary reports completed');
      return null;
    } catch (error) {
      console.error('Error in weekly summary:', error);
      throw error;
    }
  });

/**
 * Clean up old activity logs (runs monthly)
 */
exports.cleanupActivityLogs = functions.pubsub
  .schedule('0 0 1 * *') // First day of each month
  .onRun(async (context) => {
    const db = admin.firestore();
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
    
    console.log('Cleaning up activity logs older than 3 months...');
    
    try {
      const oldLogsQuery = await db.collection('activity_logs')
        .where('timestamp', '<', threeMonthsAgo)
        .get();
      
      const batch = db.batch();
      oldLogsQuery.docs.forEach(doc => {
        batch.delete(doc.ref);
      });
      
      await batch.commit();
      console.log(`Deleted ${oldLogsQuery.size} old activity logs`);
      return null;
    } catch (error) {
      console.error('Error cleaning up activity logs:', error);
      throw error;
    }
  });

// ============================================================================
// CALLABLE FUNCTIONS (called from client)
// ============================================================================

/**
 * Send board invitation email
 */
exports.sendBoardInviteEmail = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError(
      'unauthenticated',
      'User must be authenticated to send invites'
    );
  }
  
  const { boardId, memberEmail } = data;
  
  if (!boardId || !memberEmail) {
    throw new functions.https.HttpsError(
      'invalid-argument',
      'boardId and memberEmail are required'
    );
  }
  
  try {
    // Get board details
    const db = admin.firestore();
    const boardDoc = await db.collection('boards').doc(boardId).get();
    
    if (!boardDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Board not found');
    }
    
    const board = boardDoc.data();
    const inviter = context.auth.token.email;
    
    // Send invitation email
    await sendInvitationEmail(memberEmail, inviter, board);
    
    console.log(`Sent invitation to ${memberEmail} for board ${board.name}`);
    return { success: true };
  } catch (error) {
    console.error('Error sending invite email:', error);
    throw new functions.https.HttpsError('internal', error.message);
  }
});

/**
 * Send task assignment notification
 */
exports.notifyTaskAssignment = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }
  
  const { taskId, boardId, assigneeEmail } = data;
  
  try {
    const db = admin.firestore();
    const taskDoc = await db.collection('boards').doc(boardId)
      .collection('tasks').doc(taskId).get();
    const boardDoc = await db.collection('boards').doc(boardId).get();
    
    if (!taskDoc.exists || !boardDoc.exists) {
      throw new functions.https.HttpsError('not-found', 'Task or board not found');
    }
    
    const task = taskDoc.data();
    const board = boardDoc.data();
    const assigner = context.auth.token.email;
    
    await sendTaskAssignmentEmail(assigneeEmail, assigner, board, task);
    
    console.log(`Sent task assignment notification to ${assigneeEmail}`);
    return { success: true };
  } catch (error) {
    console.error('Error sending task assignment notification:', error);
    throw new functions.https.HttpsError('internal', error.message);
  }
});

/**
 * Send task completion notification to board members
 */
exports.notifyTaskCompletion = functions.https.onCall(async (data, context) => {
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }
  
  const { taskId, boardId } = data;
  
  try {
    const db = admin.firestore();
    const taskDoc = await db.collection('boards').doc(boardId)
      .collection('tasks').doc(taskId).get();
    const boardDoc = await db.collection('boards').doc(boardId).get();
    
    const task = taskDoc.data();
    const board = boardDoc.data();
    const completer = context.auth.token.email;
    
    // Notify all members except the person who completed the task
    for (const member of board.members) {
      if (member.email !== completer) {
        await sendTaskCompletionEmail(member.email, completer, board, task);
      }
    }
    
    console.log(`Sent task completion notifications for task ${task.title}`);
    return { success: true };
  } catch (error) {
    console.error('Error sending task completion notification:', error);
    throw new functions.https.HttpsError('internal', error.message);
  }
});

// ============================================================================
// FIRESTORE TRIGGERS
// ============================================================================

/**
 * Automatically send email when a new task is created with an assignee
 */
exports.onTaskCreated = functions.firestore
  .document('boards/{boardId}/tasks/{taskId}')
  .onCreate(async (snap, context) => {
    const task = snap.data();
    const { boardId } = context.params;
    
    // Only send if task is assigned to someone
    if (!task.assignedTo) return null;
    
    try {
      const db = admin.firestore();
      const boardDoc = await db.collection('boards').doc(boardId).get();
      const board = boardDoc.data();
      
      // Get creator's email
      const creatorDoc = await db.collection('users').doc(task.createdBy).get();
      const creator = creatorDoc.data();
      
      await sendTaskAssignmentEmail(
        task.assignedTo,
        creator.email,
        board,
        task
      );
      
      console.log(`Auto-sent assignment email for new task: ${task.title}`);
      return null;
    } catch (error) {
      console.error('Error in onTaskCreated trigger:', error);
      return null; // Don't throw - triggers shouldn't fail the original operation
    }
  });

/**
 * Update board statistics when task is modified
 */
exports.updateBoardStats = functions.firestore
  .document('boards/{boardId}/tasks/{taskId}')
  .onWrite(async (change, context) => {
    const { boardId } = context.params;
    const db = admin.firestore();
    
    try {
      // Recalculate task counts
      const tasksSnapshot = await db.collection('boards').doc(boardId)
        .collection('tasks').get();
      
      const taskCount = tasksSnapshot.size;
      const completedCount = tasksSnapshot.docs.filter(
        doc => doc.data().completed
      ).length;
      
      await db.collection('boards').doc(boardId).update({
        taskCount,
        completedCount,
        lastModified: admin.firestore.FieldValue.serverTimestamp()
      });
      
      return null;
    } catch (error) {
      console.error('Error updating board stats:', error);
      return null;
    }
  });

// ============================================================================
// EMAIL TEMPLATES
// ============================================================================

async function sendDeadlineReminderEmail(toEmail, board, tasks) {
  const tasksList = tasks.map(task => `
    <tr>
      <td style="padding: 12px; border-bottom: 1px solid #e5e7eb;">
        <strong>${task.title}</strong>
        ${task.description ? `<br><span style="color: #6b7280; font-size: 14px;">${task.description}</span>` : ''}
      </td>
      <td style="padding: 12px; border-bottom: 1px solid #e5e7eb; text-align: right; white-space: nowrap;">
        ${task.deadline ? new Date(task.deadline.toDate()).toLocaleString() : 'No deadline'}
      </td>
    </tr>
  `).join('');
  
  const mailOptions = {
    from: `StudySync <${functions.config().email.user}>`,
    to: toEmail,
    subject: `📚 ${tasks.length} task(s) due soon in "${board.name}"`,
    html: `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 40px auto; background: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
          <!-- Header -->
          <div style="background: linear-gradient(135deg, #6366f1, #8b5cf6); padding: 32px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">⏰ Upcoming Deadlines</h1>
          </div>
          
          <!-- Content -->
          <div style="padding: 32px;">
            <p style="font-size: 16px; margin-bottom: 24px;">
              Hi there! You have <strong>${tasks.length} task(s)</strong> due within the next 24 hours in your board <strong>"${board.name}"</strong>.
            </p>
            
            <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
              <thead>
                <tr style="background-color: #f3f4f6;">
                  <th style="padding: 12px; text-align: left; font-weight: 600; border-bottom: 2px solid #e5e7eb;">Task</th>
                  <th style="padding: 12px; text-align: right; font-weight: 600; border-bottom: 2px solid #e5e7eb;">Deadline</th>
                </tr>
              </thead>
              <tbody>
                ${tasksList}
              </tbody>
            </table>
            
            <p style="font-size: 14px; color: #6b7280; margin-bottom: 24px;">
              Don't let these tasks slip! Log in to StudySync to mark them as complete.
            </p>
            
            <div style="text-align: center;">
              <a href="${functions.config().app?.url || 'https://your-app.com'}" style="display: inline-block; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Open StudySync
              </a>
            </div>
          </div>
          
          <!-- Footer -->
          <div style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
            <p style="font-size: 12px; color: #6b7280; margin: 0;">
              You're receiving this because you're a member of "${board.name}".<br>
              <a href="#" style="color: #6366f1; text-decoration: none;">Manage notification preferences</a>
            </p>
          </div>
        </div>
      </body>
      </html>
    `
  };
  
  return gmailTransporter.sendMail(mailOptions);
}

async function sendInvitationEmail(toEmail, inviterEmail, board) {
  const mailOptions = {
    from: `StudySync <${functions.config().email.user}>`,
    to: toEmail,
    subject: `${inviterEmail} invited you to join "${board.name}" on StudySync`,
    html: `
      <!DOCTYPE html>
      <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 40px auto; background: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
          <div style="background: linear-gradient(135deg, #6366f1, #8b5cf6); padding: 32px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">🎉 You're Invited!</h1>
          </div>
          
          <div style="padding: 32px;">
            <p style="font-size: 16px; margin-bottom: 24px;">
              <strong>${inviterEmail}</strong> has invited you to collaborate on <strong>"${board.name}"</strong>!
            </p>
            
            ${board.description ? `
              <div style="background-color: #f3f4f6; padding: 16px; border-radius: 8px; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 14px; color: #4b5563;">${board.description}</p>
              </div>
            ` : ''}
            
            <p style="font-size: 14px; color: #6b7280; margin-bottom: 24px;">
              StudySync helps teams collaborate on study plans, track progress, and stay accountable. Accept this invitation to get started!
            </p>
            
            <div style="text-align: center;">
              <a href="${functions.config().app?.url || 'https://your-app.com'}" style="display: inline-block; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Accept Invitation
              </a>
            </div>
          </div>
          
          <div style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
            <p style="font-size: 12px; color: #6b7280; margin: 0;">
              New to StudySync? <a href="${functions.config().app?.url || 'https://your-app.com'}" style="color: #6366f1; text-decoration: none;">Create a free account</a>
            </p>
          </div>
        </div>
      </body>
      </html>
    `
  };
  
  return gmailTransporter.sendMail(mailOptions);
}

async function sendTaskAssignmentEmail(toEmail, assignerEmail, board, task) {
  const mailOptions = {
    from: `StudySync <${functions.config().email.user}>`,
    to: toEmail,
    subject: `📋 New task assigned: "${task.title}"`,
    html: `
      <!DOCTYPE html>
      <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 40px auto; background: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
          <div style="background: linear-gradient(135deg, #6366f1, #8b5cf6); padding: 32px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">📋 New Task Assignment</h1>
          </div>
          
          <div style="padding: 32px;">
            <p style="font-size: 16px; margin-bottom: 24px;">
              <strong>${assignerEmail}</strong> has assigned you a new task in <strong>"${board.name}"</strong>:
            </p>
            
            <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; border-left: 4px solid #6366f1; margin-bottom: 24px;">
              <h2 style="margin: 0 0 12px 0; font-size: 20px; color: #1f2937;">${task.title}</h2>
              ${task.description ? `<p style="margin: 0; font-size: 14px; color: #6b7280;">${task.description}</p>` : ''}
              ${task.deadline ? `
                <p style="margin: 12px 0 0 0; font-size: 14px; color: #dc2626; font-weight: 600;">
                  ⏰ Due: ${new Date(task.deadline.toDate()).toLocaleString()}
                </p>
              ` : ''}
            </div>
            
            <div style="text-align: center;">
              <a href="${functions.config().app?.url || 'https://your-app.com'}" style="display: inline-block; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                View Task
              </a>
            </div>
          </div>
          
          <div style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
            <p style="font-size: 12px; color: #6b7280; margin: 0;">
              Board: "${board.name}"
            </p>
          </div>
        </div>
      </body>
      </html>
    `
  };
  
  return gmailTransporter.sendMail(mailOptions);
}

async function sendTaskCompletionEmail(toEmail, completerEmail, board, task) {
  const mailOptions = {
    from: `StudySync <${functions.config().email.user}>`,
    to: toEmail,
    subject: `✅ Task completed: "${task.title}"`,
    html: `
      <!DOCTYPE html>
      <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 40px auto; background: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
          <div style="background: linear-gradient(135deg, #10b981, #059669); padding: 32px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">✅ Task Completed!</h1>
          </div>
          
          <div style="padding: 32px;">
            <p style="font-size: 16px; margin-bottom: 24px;">
              Great news! <strong>${completerEmail}</strong> has completed a task in <strong>"${board.name}"</strong>:
            </p>
            
            <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; border-left: 4px solid #10b981; margin-bottom: 24px;">
              <h2 style="margin: 0 0 12px 0; font-size: 20px; color: #1f2937; text-decoration: line-through;">${task.title}</h2>
              ${task.description ? `<p style="margin: 0; font-size: 14px; color: #6b7280;">${task.description}</p>` : ''}
            </div>
            
            <p style="font-size: 14px; color: #6b7280; margin-bottom: 24px;">
              Keep up the momentum! Check your board to see what's next.
            </p>
            
            <div style="text-align: center;">
              <a href="${functions.config().app?.url || 'https://your-app.com'}" style="display: inline-block; background: linear-gradient(135deg, #10b981, #059669); color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                View Board
              </a>
            </div>
          </div>
          
          <div style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
            <p style="font-size: 12px; color: #6b7280; margin: 0;">
              Board: "${board.name}"
            </p>
          </div>
        </div>
      </body>
      </html>
    `
  };
  
  return gmailTransporter.sendMail(mailOptions);
}

async function sendWeeklySummaryEmail(toEmail, board, stats) {
  const mailOptions = {
    from: `StudySync <${functions.config().email.user}>`,
    to: toEmail,
    subject: `📊 Weekly summary for "${board.name}"`,
    html: `
      <!DOCTYPE html>
      <html>
      <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0; background-color: #f9fafb;">
        <div style="max-width: 600px; margin: 40px auto; background: white; border-radius: 12px; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1); overflow: hidden;">
          <div style="background: linear-gradient(135deg, #6366f1, #8b5cf6); padding: 32px; text-align: center;">
            <h1 style="color: white; margin: 0; font-size: 28px; font-weight: bold;">📊 Weekly Summary</h1>
          </div>
          
          <div style="padding: 32px;">
            <p style="font-size: 16px; margin-bottom: 24px;">
              Here's your weekly progress report for <strong>"${board.name}"</strong>:
            </p>
            
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px;">
              <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center;">
                <div style="font-size: 32px; font-weight: bold; color: #6366f1; margin-bottom: 8px;">${stats.completedThisWeek}</div>
                <div style="font-size: 14px; color: #6b7280;">Completed This Week</div>
              </div>
              <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center;">
                <div style="font-size: 32px; font-weight: bold; color: #8b5cf6; margin-bottom: 8px;">${stats.createdThisWeek}</div>
                <div style="font-size: 14px; color: #6b7280;">Created This Week</div>
              </div>
              <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center;">
                <div style="font-size: 32px; font-weight: bold; color: #10b981; margin-bottom: 8px;">${stats.totalTasks}</div>
                <div style="font-size: 14px; color: #6b7280;">Total Tasks</div>
              </div>
              <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; text-align: center;">
                <div style="font-size: 32px; font-weight: bold; color: ${stats.overdue > 0 ? '#dc2626' : '#6b7280'}; margin-bottom: 8px;">${stats.overdue}</div>
                <div style="font-size: 14px; color: #6b7280;">Overdue</div>
              </div>
            </div>
            
            ${stats.overdue > 0 ? `
              <div style="background-color: #fef2f2; padding: 16px; border-radius: 8px; border-left: 4px solid #dc2626; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 14px; color: #991b1b;">
                  ⚠️ You have ${stats.overdue} overdue task(s). Consider reviewing your deadlines!
                </p>
              </div>
            ` : `
              <div style="background-color: #f0fdf4; padding: 16px; border-radius: 8px; border-left: 4px solid #10b981; margin-bottom: 24px;">
                <p style="margin: 0; font-size: 14px; color: #065f46;">
                  ✨ Great job! You're on track with all your tasks.
                </p>
              </div>
            `}
            
            <div style="text-align: center;">
              <a href="${functions.config().app?.url || 'https://your-app.com'}" style="display: inline-block; background: linear-gradient(135deg, #6366f1, #8b5cf6); color: white; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                Open StudySync
              </a>
            </div>
          </div>
          
          <div style="background-color: #f9fafb; padding: 24px; text-align: center; border-top: 1px solid #e5e7eb;">
            <p style="font-size: 12px; color: #6b7280; margin: 0;">
              Weekly summaries are sent every Sunday at 6 PM.<br>
              <a href="#" style="color: #6366f1; text-decoration: none;">Manage preferences</a>
            </p>
          </div>
        </div>
      </body>
      </html>
    `
  };
  
  return gmailTransporter.sendMail(mailOptions);
}

// ============================================================================
// CONFIGURATION SETUP INSTRUCTIONS
// ============================================================================

// To set configuration values, run these commands in your terminal:
// firebase functions:config:set email.user="your-email@gmail.com"
// firebase functions:config:set email.password="your-app-password"
// firebase functions:config:set app.url="https://your-app.com"
//
// For SendGrid:
// firebase functions:config:set sendgrid.key="YOUR_SENDGRID_API_KEY"
//
// For Mailgun:
// firebase functions:config:set mailgun.key="YOUR_MAILGUN_API_KEY"
// firebase functions:config:set mailgun.domain="mg.your-domain.com"
