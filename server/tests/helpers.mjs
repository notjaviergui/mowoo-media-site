import { EventEmitter } from "node:events";
import { loadConfig } from "../agent/config.js";

export class FakeSocket extends EventEmitter {
  readyState = 1;
  sent = [];
  send(data) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close");
  }
  receive(message) {
    this.emit("message", Buffer.from(JSON.stringify(message)));
  }
  ofType(type, key = "type") {
    return this.sent.filter((message) => message[key] === type);
  }
}

export const quietLog = { info() {}, warn() {}, error() {} };

export const testConfig = (env = {}) =>
  loadConfig({
    OPENAI_API_KEY: "sk-test",
    PUBLIC_BASE_URL: "https://agent.example.com",
    TWILIO_ACCOUNT_SID: "ACtest",
    TWILIO_AUTH_TOKEN: "token",
    ...env,
  });

export const voiced = Buffer.alloc(160, 0x00).toString("base64");
export const silent = Buffer.alloc(160, 0xff).toString("base64");

export const sampleBrief = (overrides = {}) => ({
  suitable: true,
  unsuitableReason: "",
  businessName: "Joe's Coffee",
  agentName: "Sam",
  summary: "A neighborhood coffee shop in Miami serving espresso drinks and pastries.",
  offerings: ["Latte $5", "Croissant $4"],
  hours: "Daily 7am–3pm",
  location: "123 Main St, Miami",
  contact: "(305) 555-0100",
  faqs: [{ q: "Do you have oat milk?", a: "Yes, at no extra charge." }],
  policies: ["Online orders are ready in 15 minutes."],
  tone: "Friendly and casual",
  gaps: ["Parking"],
  ...overrides,
});

export const sampleCrawl = (host = "joescoffee.com") => ({
  finalUrl: `https://${host}/`,
  host,
  siteName: "Joe's Coffee",
  description: "Coffee in Miami",
  headings: [],
  structured: [],
  phones: [],
  emails: [],
  pages: [{ url: `https://${host}/`, title: "Joe's Coffee", text: "Espresso and pastries. ".repeat(40) }],
  chars: 920,
});
