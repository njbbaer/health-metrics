import type { Agent, AgentEvent, ChatMessage, UserMessage } from "../server/agent.ts";

/** How a reply goes, as the events it gives for the user's message. */
export type Reply = (message: UserMessage, signal: AbortSignal) => AsyncIterable<AgentEvent>;

export type FakeAgent = Agent & { conversation: ChatMessage[]; replies: Reply[] };

/**
 * A stand-in for Claude. Its conversation is `conversation`, and it gives the replies a test puts
 * in `replies`, in order, then echoes each message.
 */
export function fakeAgent(): FakeAgent {
  return {
    conversation: [],
    replies: [],
    async history() {
      return structuredClone(this.conversation);
    },
    async *reply(message, signal) {
      this.conversation.push({ role: "user", ...message });
      const answer = { role: "assistant" as const, text: "" };
      try {
        for await (const event of (this.replies.shift() ?? echo)(message, signal)) {
          if (event.type === "text") answer.text += event.text;
          yield event;
        }
      } finally {
        if (answer.text) this.conversation.push(answer);
      }
    },
    async clear() {
      this.conversation = [];
    },
    async takeBack(id) {
      const at = this.conversation.findIndex(
        (message) => message.role === "user" && message.id === id,
      );
      if (at >= 0) this.conversation.splice(at);
    },
  };
}

async function* echo({ text }: UserMessage): AsyncIterable<AgentEvent> {
  yield { type: "status", status: "Thinking" };
  yield { type: "text", text: `You said: ${text}` };
}
