import { privacyFindings } from "../shared/privacy";
import { base, days, readSaved, roles, today, topics, type Row } from "./data";
import { people, type Person } from "./engine";

export type SpaceId = "folio" | "atlas" | "studio" | "club" | "company";
export type DemoSpace = {
  id: SpaceId;
  name: string;
  kind: "project" | "group" | "company";
  members: Person[];
  color: string;
};

export const spaces: DemoSpace[] = [
  {
    id: "folio",
    name: "Folio",
    kind: "project",
    members: ["Bình"],
    color: "#ffbb70",
  },
  {
    id: "atlas",
    name: "Atlas",
    kind: "project",
    members: ["Bình"],
    color: "#cbb5ff",
  },
  {
    id: "studio",
    name: "Pixel Studio",
    kind: "group",
    members: ["Bình", "Chi", "Duy"],
    color: "#a2ddb4",
  },
  {
    id: "club",
    name: "NoSleep Club",
    kind: "group",
    members: ["Bình", "An", "Hà", "Chi"],
    color: "#ffa993",
  },
  {
    id: "company",
    name: "Northstar Bank",
    kind: "company",
    members: [...people],
    color: "#9fd5ff",
  },
];

type LocalId = Exclude<SpaceId, "company">;
type Milestone = [end: string, en: string, vi: string];
type Task = [daysBefore: number, role: number, en: string, vi: string];
const schedules: Record<LocalId, { milestones: Milestone[]; tasks: Task[] }> = {
  folio: {
    milestones: [
      ["02-25", "Portrait series", "Bộ ảnh chân dung"],
      ["06-14", "Street photography", "Ảnh đường phố"],
      ["09-23", "Travel journal", "Nhật ký hành trình"],
      ["12-24", "Year in pictures", "Một năm qua ảnh"],
    ],
    tasks: [
      [17, 0, "Selected cover photos", "Chọn ảnh bìa"],
      [10, 0, "Wrote image captions", "Viết chú thích ảnh"],
      [4, 2, "Tested the mobile gallery", "Thử thư viện ảnh trên điện thoại"],
      [0, 0, "Published the collection", "Đăng bộ ảnh"],
    ],
  },
  atlas: {
    milestones: [
      ["03-12", "Old town", "Phố cổ"],
      ["05-29", "River walk", "Đường ven sông"],
      ["08-16", "Hill trail", "Đường mòn trên đồi"],
      ["12-21", "Lakeside loop", "Đường vòng quanh hồ"],
    ],
    tasks: [
      [23, 0, "Sketched the walking route", "Phác thảo tuyến đi bộ"],
      [11, 0, "Mapped rest stops", "Đánh dấu điểm nghỉ"],
      [6, 1, "Checked distance markers", "Rà lại các mốc khoảng cách"],
      [0, 2, "Tested the offline map", "Thử bản đồ ngoại tuyến"],
    ],
  },
  studio: {
    milestones: [
      ["02-14", "Icon library", "Thư viện biểu tượng"],
      ["05-19", "Calendar widget", "Tiện ích lịch"],
      ["10-05", "Photo editor", "Trình sửa ảnh"],
      ["12-23", "Color picker", "Bộ chọn màu"],
    ],
    tasks: [
      [26, 0, "Drafted the design brief", "Viết yêu cầu thiết kế"],
      [15, 0, "Built the first prototype", "Dựng bản mẫu đầu tiên"],
      [12, 1, "Reviewed spacing", "Rà lại khoảng cách"],
      [8, 2, "Tested keyboard navigation", "Thử điều hướng bằng bàn phím"],
      [2, 3, "Reported a contrast issue", "Báo lỗi độ tương phản"],
      [0, 0, "Adjusted dark mode colors", "Chỉnh màu cho chế độ tối"],
    ],
  },
  club: {
    milestones: [
      ["01-30", "Game night", "Đêm trò chơi"],
      ["04-21", "Code jam", "Buổi lập trình chung"],
      ["07-28", "Design sprint", "Tuần thiết kế"],
      ["12-24", "Demo night", "Đêm trình diễn"],
    ],
    tasks: [
      [21, 0, "Drafted the event schedule", "Lên lịch chương trình"],
      [16, 0, "Designed the poster", "Thiết kế áp phích"],
      [9, 2, "Tested the signup form", "Thử biểu mẫu đăng ký"],
      [
        5,
        1,
        "Reviewed volunteer assignments",
        "Rà lại phân công tình nguyện viên",
      ],
      [1, 2, "Checked the projector", "Kiểm tra máy chiếu"],
      [
        0,
        0,
        "Compiled participant feedback",
        "Tổng hợp góp ý của người tham dự",
      ],
    ],
  },
};

const translations = new Map<string, string>();
function seedRows(id: LocalId): Row[] {
  const { members, kind } = spaces.find((space) => space.id === id)!;
  const { milestones, tasks } = schedules[id];
  return milestones
    .flatMap(([end, en, vi], m) =>
      tasks.map(([offset, role, task, taskVi], i): Row => {
        const day = days[days.indexOf("2026-" + end) - offset];
        const key = id.toUpperCase() + "-" + day;
        translations.set(key, vi + " · " + taskVi);
        const author = (i + m) % members.length;
        const state =
          kind === "project"
            ? "personal"
            : m === milestones.length - 1 && i >= tasks.length - 2
              ? "pending"
              : "verified";
        return {
          id: key,
          day,
          person: members[author],
          role,
          stream: 0,
          topic: 0,
          state,
          title: en + " · " + task,
          reviewer:
            state === "verified"
              ? members[(author + 1) % members.length]
              : undefined,
        };
      }),
    )
    .reverse();
}
const seeds = {
  folio: seedRows("folio"),
  atlas: seedRows("atlas"),
  studio: seedRows("studio"),
  club: seedRows("club"),
};

export function demoTitle(row: Row, vi: boolean): string {
  if (row.source === "OUT-01")
    return vi ? "Đối soát ngoại lệ" : "Exception reconciliation";
  if (vi && translations.has(row.id)) return translations.get(row.id)!;
  return row.title || topics[row.topic][vi ? 1 : 0];
}

type Entry = { title: string; role: number };
function validEntry(entry: Entry): boolean {
  return (
    !!entry &&
    typeof entry.title === "string" &&
    !!entry.title.trim() &&
    entry.title.length <= 90 &&
    Number.isInteger(entry.role) &&
    !!roles[entry.role] &&
    !privacyFindings(entry.title).length &&
    !/@|\d{7}|secret|customer|password|khách hàng|mật khẩu/i.test(entry.title)
  );
}
const storageKey = (id: LocalId) => "curnul.demo.v1." + id;
function readEntries(id: LocalId): Entry[] {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(id)) || "[]");
    if (Array.isArray(saved))
      return saved
        .filter(validEntry)
        .map(({ title, role }) => ({ title, role }));
  } catch {
    // A damaged or unavailable store leaves the sample visible.
  }
  return [];
}

export function demoRows(id: SpaceId): Row[] {
  if (id === "company") {
    const saved = readSaved();
    return [...saved.added, ...base].map((row) => ({
      ...row,
      ...saved.patch[row.id],
    }));
  }
  // Derive identity and review status locally, even for edited browser storage.
  const added = readEntries(id).map(({ title, role }, i): Row => ({
    id: id.toUpperCase() + "-LOCAL-" + (i + 1),
    day: today,
    title,
    role,
    person: "Bình",
    stream: 0,
    topic: 0,
    state: id === "folio" || id === "atlas" ? "personal" : "pending",
  }));
  return [...added.reverse(), ...seeds[id].map((r) => ({ ...r }))];
}

export function addDemoRow(id: SpaceId, title: string, role: number): boolean {
  if (id === "company" || !validEntry({ title, role })) return false;
  try {
    localStorage.setItem(
      storageKey(id),
      JSON.stringify([...readEntries(id), { title: title.trim(), role }]),
    );
    return true;
  } catch {
    return false;
  }
}

export function resetDemoSpace(id: SpaceId): boolean {
  if (id === "company") return false;
  try {
    localStorage.removeItem(storageKey(id));
    return true;
  } catch {
    return false;
  }
}

export function myRows(): Row[] {
  return spaces
    .flatMap(({ id }) => demoRows(id))
    .filter((row) => row.person === "Bình" && row.state !== "declined")
    .sort((a, b) => b.day.localeCompare(a.day));
}
