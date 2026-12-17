// Case studies for the Our Work previews and the /work/:slug pages.
//
// Each performance study has two highlight tiles and two charts: charts[0] backs highlights[0],
// charts[1] backs highlights[1]. A chart's change is its average month with Moowo
// (from `startIndex`) against its average month before, and tests/caseStudies.test.mjs
// checks it matches the tile, so the numbers can't drift apart.
//
// `placeholder: true` marks invented figures. Replace them with real data, then
// set it to false. Blue North Medical Group's +20% and +26% are real.
// `card` sets how the client image sits on the card front:
//   cover: full-bleed photo · top: image fills the top, fading into `background`
//   logo: logo centred on a light `background`

import { projects } from "./projects.mjs";

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Twelve monthly points from a start month, e.g. monthly("2025-12", [...]).
function monthly(start, values) {
  const [year, month] = start.split("-").map(Number);
  return values.map((value, index) => {
    const date = new Date(year, month - 1 + index, 1);
    const label = monthNames[date.getMonth()];
    return { label, full: `${label} ${date.getFullYear()}`, value };
  });
}

export const caseStudies = [
  {
    slug: "blue-north-medical-group",
    client: "Blue North Medical Group",
    placeholder: false,
    period: "Jun – Nov 2026",
    card: { fit: "cover", position: "50% 30%", previewPosition: "50% -40cqw" },
    highlights: [
      { label: "Short-form content", value: "+20%", tone: "light" },
      { label: "New patient leads", value: "+26%", tone: "accent" },
    ],
    summary: "Turning medical expertise into short videos people actually watch.",
    whatWeDid: [
      "Planned quizzes, myth-busters and patient questions",
      "Filmed and edited 18 vertical videos a month",
      "Added captions, motion graphics and sound",
    ],
    challenge: "Blue North’s doctors had plenty to say, but posting was patchy and the videos ran long. People scrolled past before the useful part, and few of them became patient enquiries.",
    approach: "We set up a simple weekly rhythm: quick quizzes, myth-busting and real patient questions, each answered in under a minute. Every video gets tight edits, captions, motion graphics and sound design, so it works with or without sound.",
    results: "Over six months Blue North published 20% more short-form content each month, and new patient leads rose 26%, from about 121 to 153 a month.",
    stats: [
      { label: "Videos delivered", value: "108", note: "in six months" },
      { label: "Leads per month", value: "153", note: "on average, up from 121" },
    ],
    charts: [
      { kind: "columns", title: "Short-form videos published", note: "Videos per month", startIndex: 6, format: {}, points: monthly("2025-12", [15, 16, 15, 14, 16, 14, 17, 18, 18, 19, 18, 18]) },
      { kind: "line", title: "New patient leads", note: "Leads per month", startIndex: 6, format: {}, points: monthly("2025-12", [118, 124, 115, 121, 127, 121, 138, 147, 152, 155, 158, 165]) },
    ],
    deliverables: ["Ongoing vertical video", "Editing, captions and motion graphics", "Sound design"],
  },
  {
    slug: "herly",
    client: "Herly.com",
    placeholder: false,
    card: { fit: "screen", background: "#d6cfc4" },
    mobileImage: "/images/Clients/herly-mobile.webp",
    summary: "We designed Herly’s site and built the backend for talent accounts, gig invitations and email confirmations.",
    challenge: "Herly serves two audiences. Producers need to book a team for a shoot or event in Miami. Models, hosts and brand ambassadors need a way to join the agency and hear about upcoming gigs.",
    whatWeDid: [
      "Designed the full website and account experience for desktop and mobile",
      "Built the backend for talent registration and gig invitations",
      "Connected the invitation process to automated confirmation emails",
    ],
    approach: "We gave visitors two clear starting points. “Book Talent” takes clients straight to a project brief. “Join Herly” takes talent to account creation. Behind the scenes, we connected those accounts to the agency’s invitation system so Herly can invite specific people to each gig.",
    results: "Herly can manage invitations through the site, and talent get a confirmation in their inbox to refer back to before a gig.",
    deliverables: ["UX strategy", "Responsive UI design", "Account creation", "Gig invitation system", "Email confirmations"],
  },
  {
    slug: "cherylxxw",
    client: "Cherylxxw",
    placeholder: true,
    period: "May – Oct 2026",
    card: { fit: "cover", position: "50% 25%", previewPosition: "50% -4cqw" },
    highlights: [
      { label: "Monthly clip views", value: "+164%", tone: "light" },
      { label: "New followers", value: "+38%", tone: "accent" },
    ],
    summary: "Turning hours of live stream into clips that travel.",
    whatWeDid: [
      "Watched every stream for the moments worth sharing",
      "Cut 35+ vertical clips a month with captions",
      "Posted daily on TikTok, Reels and Shorts",
    ],
    challenge: "Cheryl streams for hours at a time, and the best moments were getting lost in the replays. Clips went out now and then, mostly as long cuts without captions.",
    approach: "We watch each stream for moments that work on their own, then cut them tight with captions and pacing built for the feed. Clips go out every day, timed to each platform’s busiest hours.",
    results: "Monthly clip views grew 164% and new followers each month rose 38%, with more viewers finding the live stream through the clips.",
    stats: [
      { label: "Clips posted", value: "214", note: "in six months" },
      { label: "Best clip", value: "1.2M", note: "views on TikTok" },
    ],
    charts: [
      { kind: "line", title: "Clip views", note: "Thousands of views per month", startIndex: 6, format: { suffix: "K" }, points: monthly("2025-11", [42, 38, 45, 40, 44, 41, 78, 96, 104, 118, 126, 138]) },
      { kind: "columns", title: "New followers", note: "Followers gained per month", startIndex: 6, format: {}, points: monthly("2025-11", [820, 760, 905, 840, 870, 805, 980, 1060, 1120, 1190, 1240, 1310]) },
    ],
    deliverables: ["Stream clipping", "Vertical editing and captions", "Sound design"],
  },
  {
    slug: "serenity-med-spa",
    client: "Serenity Med Spa",
    placeholder: true,
    period: "Jun – Nov 2026",
    card: { fit: "cover", position: "52% 50%" },
    highlights: [
      { label: "Booked consultations", value: "+47%", tone: "light" },
      { label: "Cost per booking", value: "−32%", tone: "accent" },
    ],
    summary: "UGC and ads that made a local med spa the first name people book.",
    whatWeDid: [
      "Filmed UGC-style videos with staff and clients",
      "Ran Meta and TikTok ads for IV therapy and fillers",
      "Tested new hooks and offers every two weeks",
    ],
    challenge: "Serenity had great reviews but relied on word of mouth. Its ads used polished stock photos that looked like every other med spa, and the cost of each booking kept climbing.",
    approach: "We swapped stock for UGC: short, honest videos of treatments, aftercare tips and client reactions, filmed on a phone. The strongest ones ran as Meta and TikTok ads, with fresh hooks and offers tested every two weeks.",
    results: "Booked consultations rose 47% and the ad cost of each booking fell 32% over six months.",
    stats: [
      { label: "UGC videos", value: "42", note: "in six months" },
      { label: "Ad variations", value: "64", note: "tested on Meta and TikTok" },
    ],
    charts: [
      { kind: "line", title: "Booked consultations", note: "Consultations booked per month", startIndex: 6, format: {}, points: monthly("2025-12", [58, 62, 55, 60, 64, 61, 72, 80, 86, 92, 98, 101]) },
      { kind: "columns", title: "Cost per booking", note: "Ad spend for each booked consultation", startIndex: 6, format: { prefix: "$" }, points: monthly("2025-12", [52, 55, 50, 54, 57, 56, 44, 40, 37, 35, 33, 31]) },
    ],
    deliverables: ["UGC videos", "Meta and TikTok ads", "Hook and offer testing"],
  },
  {
    slug: "ecobel-med-spa",
    client: "Ecobel Med Spa",
    placeholder: true,
    period: "May – Oct 2026",
    card: { fit: "cover", position: "62% 50%" },
    highlights: [
      { label: "New client bookings", value: "+38%", tone: "light" },
      { label: "Return on ad spend", value: "+64%", tone: "accent" },
    ],
    summary: "Making a luxury med spa’s ads feel as personal as its treatments.",
    whatWeDid: [
      "Made UGC videos with injectors and clients",
      "Built ad campaigns for injectables and facials",
      "Matched each ad to its own booking page",
    ],
    challenge: "Ecobel’s feed was beautiful, but its ads didn’t convert. Polished promo graphics got likes, not bookings, and new clients were hard to tell apart from regulars in the numbers.",
    approach: "We built the ads around UGC: injectors explaining treatments in their own words, and clients sharing how it felt. Each ad pointed to a booking page for that treatment, so we could see exactly what every video brought in.",
    results: "New client bookings rose 38% and return on ad spend grew 64% in six months.",
    stats: [
      { label: "UGC videos", value: "36", note: "in six months" },
      { label: "Booking pages", value: "8", note: "one for each treatment" },
    ],
    charts: [
      { kind: "line", title: "New client bookings", note: "First-time clients booked per month", startIndex: 6, format: {}, points: monthly("2025-11", [84, 90, 80, 88, 92, 86, 104, 112, 118, 122, 126, 136]) },
      { kind: "columns", title: "Return on ad spend", note: "Revenue for every $1 spent, per month", startIndex: 6, format: { decimals: 1, suffix: "×" }, points: monthly("2025-11", [2.1, 2.3, 2.0, 2.2, 2.4, 2.2, 3.0, 3.4, 3.6, 3.7, 3.8, 4.1]) },
    ],
    deliverables: ["UGC videos", "Meta, Instagram and TikTok ads", "Treatment booking pages"],
  },
  {
    slug: "inopera",
    client: "Inopera",
    placeholder: true,
    period: "Apr – Sep 2026",
    card: { fit: "cover", position: "45% 60%" },
    highlights: [
      { label: "Click-through rate", value: "+41%", tone: "light" },
      { label: "Return on ad spend", value: "+58%", tone: "accent" },
    ],
    summary: "Giving a pair of headphones a story beyond the spec sheet.",
    whatWeDid: [
      "Directed close-up product photography",
      "Made short video ads around everyday listening",
      "Tested 48 ad variations to find the winners",
    ],
    challenge: "Inopera’s ads led with specifications: battery life, drivers, noise cancelling. They looked like every other headphone ad, and fewer than 1 in 100 people clicked.",
    approach: "We built a visual world around everyday listening: the commute, the desk, the late flight. Close-up details and short, purposeful edits, then steady testing of hooks, formats and offers.",
    results: "Click-through rate rose 41% and return on ad spend grew 58%, while the cost of each purchase fell from $24.10 to $15.20.",
    stats: [
      { label: "Ad variations tested", value: "48", note: "across Meta and TikTok" },
      { label: "Cost per purchase", value: "$15.20", note: "down from $24.10" },
    ],
    charts: [
      { kind: "line", title: "Click-through rate", note: "Average across all ads, per month", startIndex: 6, format: { decimals: 2, suffix: "%" }, points: monthly("2025-10", [0.92, 0.88, 0.95, 0.9, 0.86, 0.89, 1.08, 1.19, 1.26, 1.31, 1.35, 1.42]) },
      { kind: "columns", title: "Return on ad spend", note: "Revenue for every $1 spent, per month", startIndex: 6, format: { decimals: 1, suffix: "×" }, points: monthly("2025-10", [1.6, 1.5, 1.7, 1.6, 1.5, 1.7, 2.1, 2.4, 2.5, 2.6, 2.7, 2.9]) },
    ],
    deliverables: ["Product photography direction", "Short-form video ads", "Creative testing"],
  },
  {
    slug: "mayu",
    client: "Mayu",
    placeholder: true,
    period: "Mar – Aug 2026",
    card: { fit: "top", background: "#3a0c0b" },
    highlights: [
      { label: "Instagram reach", value: "+87%", tone: "light" },
      { label: "Reservations", value: "+31%", tone: "accent" },
    ],
    summary: "Bringing the character of a Peruvian kitchen into every post.",
    whatWeDid: [
      "Set three content pillars: kitchen, plates and people",
      "Art-directed weekly shoots and stories",
      "Built a brand toolkit the team uses every day",
    ],
    challenge: "Mayu has a strong identity and a dining room full of atmosphere, but its feed didn’t show it. Posts were irregular, and most bookings still came by phone from regulars.",
    approach: "We paired a consistent visual language with content about the food, the room and the people behind it. A shared toolkit of templates and colors keeps every post recognizably Mayu, and every post links to bookings.",
    results: "Instagram reach grew 87% and monthly reservations rose 31% over six months.",
    stats: [
      { label: "Posts and stories", value: "156", note: "in six months" },
      { label: "Reach per post", value: "4.8K", note: "on average, up from 2.6K" },
    ],
    charts: [
      { kind: "line", title: "Instagram reach", note: "Thousands of accounts reached per month", startIndex: 6, format: { suffix: "K" }, points: monthly("2025-09", [18, 16, 19, 17, 18, 20, 24, 29, 33, 36, 38, 42]) },
      { kind: "columns", title: "Reservations", note: "Bookings per month", startIndex: 6, format: {}, points: monthly("2025-09", [410, 385, 432, 398, 420, 415, 470, 505, 530, 552, 568, 598]) },
    ],
    deliverables: ["Content pillars", "Social art direction", "Brand asset toolkit"],
  },
  {
    slug: "miami-mojito-company",
    client: "Miami Mojito Company",
    placeholder: true,
    period: "May – Oct 2026",
    card: { fit: "logo", background: "#f7ead6" },
    highlights: [
      { label: "Engagement rate", value: "+52%", tone: "light" },
      { label: "Online orders", value: "+36%", tone: "accent" },
    ],
    summary: "Making a playful identity instantly recognizable.",
    whatWeDid: [
      "Applied the illustrated identity across social",
      "Designed a template system the team can reuse",
      "Planned three seasonal campaigns",
    ],
    challenge: "Miami Mojito Company had a fun illustrated identity, but every post looked different. The brand felt inconsistent, and engagement had been flat for months.",
    approach: "We let the illustrations lead, with playful layouts and a repeatable template system. Seasonal stories give the feed a rhythm and a reason to order now.",
    results: "Engagement rate rose 52% and online orders grew 36% over six months.",
    stats: [
      { label: "Seasonal campaigns", value: "3", note: "in six months" },
      { label: "Assets delivered", value: "120+", note: "posts, stories and ads" },
    ],
    charts: [
      { kind: "line", title: "Engagement rate", note: "Average per post, each month", startIndex: 6, format: { decimals: 1, suffix: "%" }, points: monthly("2025-11", [2.1, 2.3, 2.0, 2.2, 2.4, 2.2, 2.8, 3.1, 3.3, 3.4, 3.6, 3.9]) },
      { kind: "columns", title: "Online orders", note: "Orders per month", startIndex: 6, format: {}, points: monthly("2025-11", [310, 295, 330, 305, 320, 300, 365, 392, 418, 430, 445, 480]) },
    ],
    deliverables: ["Identity applications", "Social content", "Campaign templates"],
  },
  {
    slug: "suches-cabins",
    client: "Suches Cabins",
    placeholder: true,
    period: "Jun – Nov 2026",
    card: { fit: "logo", background: "#e9e2d7" },
    highlights: [
      { label: "Website visits", value: "+63%", tone: "light" },
      { label: "Direct bookings", value: "+29%", tone: "accent" },
    ],
    summary: "Turning a sense of place into a reason to book direct.",
    whatWeDid: [
      "Shot the cabins across mornings, trails and evenings",
      "Wrote destination stories for the site and social",
      "Planned content around each season",
    ],
    challenge: "Suches Cabins relied on booking platforms that take a cut of every stay. On those sites the cabins looked like any other listing, and their own website got little traffic.",
    approach: "We built a story around quiet mornings, outdoor moments and the details that make a stay memorable, then pointed every piece of content back to the cabins’ own website.",
    results: "Website visits grew 63% and direct bookings rose 29%. Direct bookings went from 33% to 41% of all stays.",
    stats: [
      { label: "Booked direct", value: "41%", note: "of all stays, up from 33%" },
      { label: "Time on site", value: "2:48", note: "average per visit" },
    ],
    charts: [
      { kind: "line", title: "Website visits", note: "Visits per month", startIndex: 6, format: {}, points: monthly("2025-12", [3200, 2950, 3400, 3100, 3350, 3000, 4300, 4750, 5100, 5300, 5550, 5970]) },
      { kind: "columns", title: "Direct bookings", note: "Stays booked on the website, per month", startIndex: 6, format: {}, points: monthly("2025-12", [48, 44, 52, 46, 50, 48, 55, 58, 62, 63, 66, 68]) },
    ],
    deliverables: ["Destination storytelling", "Photo and video shoots", "Seasonal content plan"],
  },
  {
    slug: "intl-rentals",
    client: "Intl Rentals",
    placeholder: true,
    period: "Apr – Sep 2026",
    card: { fit: "logo", background: "#e8dbef" },
    highlights: [
      { label: "Quote requests", value: "+34%", tone: "light" },
      { label: "Returning customers", value: "+18%", tone: "accent" },
    ],
    summary: "One clear look across every step of renting.",
    whatWeDid: [
      "Rolled the identity out across every touchpoint",
      "Made templates for listings, quotes and social",
      "Mapped the journey from first click to return",
    ],
    challenge: "Intl Rentals looked different on its website, its quotes and its social pages. Customers weren’t always sure they were dealing with the same company.",
    approach: "We used a clear visual system and practical content, like how-tos, FAQs and before-you-book guides, to make the brand easier to recognize and understand.",
    results: "Quote requests rose 34% and returning customers grew 18%, as the same look carried from the first ad to the final invoice.",
    stats: [
      { label: "Templates delivered", value: "32", note: "for sales, social and support" },
      { label: "Touchpoints updated", value: "14", note: "web, print and social" },
    ],
    charts: [
      { kind: "columns", title: "Quote requests", note: "Requests per month", startIndex: 6, format: {}, points: monthly("2025-10", [150, 142, 158, 146, 155, 149, 178, 190, 198, 205, 212, 223]) },
      { kind: "line", title: "Returning customers", note: "Repeat rentals per month", startIndex: 6, format: {}, points: monthly("2025-10", [62, 58, 65, 60, 63, 62, 68, 70, 72, 74, 75, 78]) },
    ],
    deliverables: ["Brand applications", "Content templates", "Customer journey map"],
  },
];

export function findCaseStudy(slug) {
  return caseStudies.find(study => study.slug === slug);
}

// The client's project entry (image, alt text, category, website).
export function projectFor(study) {
  return projects.find(project => project.title === study.client);
}
