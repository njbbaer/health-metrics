import type { Agent, AgentEvent, ChatMessage, UserMessage } from "../agent.ts";

/** How a reply goes, as the events it gives for the user's message. */
export type Reply = (message: UserMessage, signal: AbortSignal) => AsyncIterable<AgentEvent>;

export type FakeAgent = Agent & { conversation: ChatMessage[]; replies: Reply[] };

/**
 * A stand-in for Claude. The conversation it starts with is `conversation`, and it gives the
 * replies a test puts in `replies`, in order, then echoes each message.
 */
export function fakeAgent(): FakeAgent {
  return {
    conversation: [],
    replies: [],
    async history() {
      return structuredClone(this.conversation);
    },
    reply(message, signal) {
      return (this.replies.shift() ?? echo)(message, signal);
    },
    async clear() {
      this.conversation = [];
    },
  };
}

async function* echo({ text }: UserMessage): AsyncIterable<AgentEvent> {
  yield { type: "status", status: "Thinking" };
  yield { type: "text", text: `You said: ${text}` };
}
