import { createHook, sleep } from "workflow";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { deliverQueueItem, loadReminderForWorkflow, queueWorkflowToken } from "@/lib/dispatch";

async function loadReminder(queueId: string) {
  "use step";
  console.log(`Loading reminder queue item ${queueId}`);
  return loadReminderForWorkflow(queueId);
}

async function sendReminder(queueId: string) {
  "use step";
  console.log(`Sending reminder queue item ${queueId}`);
  return deliverQueueItem(queueId);
}

export async function sendReminderWorkflow(queueId: string) {
  "use workflow";

  using hook = createHook({ token: queueWorkflowToken(queueId) });
  const conflict = await hook.getConflict();
  if (conflict) {
    console.log(`Skipping reminder ${queueId} because another workflow already owns it`);
    return { queueId, sent: false, skipped: true };
  }

  const item = await loadReminder(queueId);
  if ((item.status !== "pending" && item.status !== "failed") || !item.scheduledFor) {
    console.log(`Skipping reminder ${queueId} because it is ${item.status}`);
    return { queueId, sent: false, skipped: true };
  }

  const dueAt = new Date(item.scheduledFor);
  if (dueAt.getTime() > Date.now() + 1_000) {
    console.log(`Sleeping until ${dueAt.toISOString()} for reminder ${queueId}`);
    await sleep(dueAt);
  }

  const result = await sendReminder(queueId);
  if (result.nextQueueId) {
    try {
      await start(sendReminderWorkflow, [result.nextQueueId], {
        hook: {
          token: queueWorkflowToken(result.nextQueueId),
        },
        deploymentId: "latest",
      });
    } catch (error) {
      if (!HookConflictError.is(error)) throw error;
    }
  }

  return { queueId, ...result };
}
