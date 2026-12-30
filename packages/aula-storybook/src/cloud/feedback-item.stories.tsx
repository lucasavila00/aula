// Each form of the row of an issue and of a comment (feedback-item.tsx), in the lists that have it (feedback-list.tsx).
import type { Meta, StoryObj } from "@storybook/react-vite";

import type { Feedback } from "../../../aula-cloud-client/src/feedback-item.tsx";
import { FeedbackByChapter, FeedbackInOrder, FeedbackList } from "../../../aula-cloud-client/src/feedback-list.tsx";
import { type BelowVideo, useWayBack } from "../../../aula-cloud-client/src/way-back.tsx";
import { NARRATOR, PARAGRAPHS } from "../happy-path/paragraphs.ts";
import { ADDRESS, ANA, BEN, CLARA, VIDEO_TITLE } from "../happy-path/team.ts";

import { storyCapabilities } from "./inertia.tsx";
import { WIDE } from "./more-menu.ts";

const meta = {
  title: "Cloud/Feedback item",
  parameters: { layout: "fullscreen" },
  globals: WIDE,
  decorators: [
    (Story) => (
      <div className="flex min-h-dvh max-w-[880px] flex-col gap-6 bg-page-canvas p-6 font-app text-[14px] leading-5 text-kumo-default">
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

const SENTENCE = "Above that line, money was uninsured.";
const row = (id: string, text: string, more?: Partial<Feedback> | null | undefined): Feedback => ({
  id: `${id}-6b1d-4e8a-a3f7-2c90d5e41b86`,
  org: "acme",
  address: ADDRESS,
  text,
  person: CLARA,
  platform: "web",
  time: "2026-12-19T14:21:00.000Z",
  ...more,
});
const menuOf = (what: string, names: readonly string[]): Feedback["menu"] => ({
  name: `the ${what} of ${CLARA}`,
  items: names.map((name) => ({ name, onClick: () => {} })),
});
const issueMenu = menuOf("issue", ["Ask agent", "Close"]);
const commentMenu = menuOf("comment", ["Answer", "Ask agent", "Close"]);
const video = { title: VIDEO_TITLE, seconds: 206, href: `/acme/v/bank?at=insured-line.4` };
const draft = { branch: "maria-edit", name: "Say what is insured" };

const issues: readonly Feedback[] = [
  row("00000001", "The last text stays on the screen for less than a second.", {
    place: { video, sentence: { kind: "says", text: SENTENCE } },
    drafts: [draft],
    menu: issueMenu,
  }),
  row("00000002", "In a list of all the projects, the row has the name of its project.", {
    platform: "mcp",
    place: { video: { ...video, project: "Finance" }, sentence: { kind: "says", text: SENTENCE } },
    menu: issueMenu,
  }),
  row("00000003", "The video does not say this sentence any more.", {
    place: {
      video: { title: VIDEO_TITLE, lost: "The video does not have the sentence any more" },
      sentence: { kind: "said", text: SENTENCE },
    },
    menu: issueMenu,
  }),
  row("00000004", "A person closed this one.", {
    place: { video, sentence: { kind: "says", text: SENTENCE } },
    answers: [
      {
        kind: "text",
        text: "The next chapter says it.",
        person: ANA,
        platform: "web",
        time: "2026-12-20T09:00:00.000Z",
        did: "closed it",
      },
    ],
  }),
  row("00000005", "The publish of a draft closed this one.", {
    place: { video, sentence: { kind: "says", text: SENTENCE } },
    answers: [{ kind: "version", version: 3, time: "2026-12-20T09:00:00.000Z", draft }],
  }),
  row("00000006", "The draft that closes this one changes its sentence.", {
    place: {
      video,
      sentence: {
        kind: "changed",
        before: { name: "Published", text: "The money spreads out, and the limit stays the same." },
        after: { name: "Draft", text: "The money spreads out, and no bank's limit rises." },
      },
    },
  }),
  row("00000007", "The draft that closes this one removes its sentence.", {
    place: { video: { title: VIDEO_TITLE }, sentence: { kind: "gone", text: SENTENCE, by: "The draft" } },
  }),
];

const comments: readonly Feedback[] = [
  row("00000011", "The last text stays on the screen for less than a second.", {
    revision: 2,
    place: { video, sentence: { kind: "says", text: SENTENCE } },
    menu: commentMenu,
    answers: [
      {
        kind: "text",
        text: "I made it three seconds long.",
        person: ANA,
        platform: "mcp",
        time: "2026-12-19T15:00:00.000Z",
        did: "closed it in revision 3",
      },
      {
        kind: "text",
        text: "It is still too short on a phone.",
        person: CLARA,
        platform: "web",
        time: "2026-12-19T15:10:00.000Z",
        did: "opened it again",
      },
    ],
  }),
  row("00000012", "Is “uninsured” too hard for new people?", {
    revision: 1,
    place: {
      video,
      sentence: {
        kind: "changed",
        before: { name: "Revision 1", text: SENTENCE },
        after: { name: "Revision 3", text: "Above that line, people could lose their money." },
      },
    },
    menu: commentMenu,
  }),
  row("00000013", "Do we need this sentence?", {
    person: BEN,
    revision: 1,
    place: { video: { title: VIDEO_TITLE }, sentence: { kind: "gone", text: SENTENCE, by: "Revision 3" } },
    menu: commentMenu,
  }),
  row("00000014", "The music is too loud in all the videos.\n\nCan we have it at half the level?", {
    revision: 2,
    menu: commentMenu,
  }),
];

/** The rows of a list that is not below a video: a row with the sentence is a link. */
export const Issues: Story = {
  render: () => <FeedbackList capabilities={storyCapabilities} codeMode={false} items={issues} />,
};
export const IssuesDark: Story = { ...Issues, globals: { ...WIDE, mode: "dark" } };
export const IssuesPhone: Story = { ...Issues, globals: { viewport: { value: "phone375", isRotated: false } } };
/** With code mode on, and a text in the search. */
export const IssuesSearch: Story = {
  render: () => <FeedbackList capabilities={storyCapabilities} codeMode words={["sentence"]} items={issues} />,
};

/** The comments on a draft: the last one is on the whole draft. */
export const Comments: Story = {
  render: () => <FeedbackList capabilities={storyCapabilities} codeMode={false} items={comments} />,
};
export const CommentsDark: Story = { ...Comments, globals: { ...WIDE, mode: "dark" } };
export const CommentsPhone: Story = { ...Comments, globals: { viewport: { value: "phone375", isRotated: false } } };

const [first, , , fourth] = PARAGRAPHS.filter(({ chapterNumber }) => chapterNumber === 3);
const [changed, gone] = [issues[5], issues[6]];
const rows = [
  { item: row("00000021", "Too fast.", { menu: issueMenu }), at: first },
  { item: row("00000022", "Say who insures it.", { person: BEN, menu: issueMenu }), at: first },
  ...(changed == null ? [] : [{ item: { ...changed, place: { sentence: changed.place?.sentence } }, at: fourth }]),
  ...(gone == null ? [] : [{ item: { ...gone, place: { sentence: gone.place?.sentence } }, at: null }]),
];

function BelowTheVideo({ chapters }: { readonly chapters: boolean }) {
  const way = useWayBack();
  const list = {
    codeMode: false,
    rows,
    video: { paragraphs: PARAGRAPHS, narrator: NARRATOR, way, row: "issue" } satisfies BelowVideo,
  };
  return chapters ? (
    <FeedbackByChapter capabilities={storyCapabilities} {...list} lost="Lost its sentence" />
  ) : (
    <FeedbackInOrder capabilities={storyCapabilities} {...list} />
  );
}

/** Below a video, in the order of the video: a row whose sentence is not in the video is first. */
export const ByChapter: Story = { render: () => <BelowTheVideo chapters /> };
export const ByChapterDark: Story = { ...ByChapter, globals: { ...WIDE, mode: "dark" } };
export const ByChapterPhone: Story = { ...ByChapter, globals: { viewport: { value: "phone375", isRotated: false } } };
/** The issues that a draft closes, below its video. */
export const InOrder: Story = { render: () => <BelowTheVideo chapters={false} /> };
