import type { WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { canContribute, memberRole } from "./Projects";
import { covers } from "./ReviewLimits";

// Eligibility at the snapshot, never a reservation or a guarantee of availability.
// A controlled project requires an explicit limit and cannot use owner fallback.
export function appealCoverage(
  data: WorkspaceData,
  item: Item,
  now = Date.now(),
): "author" | "blocked" | "owner" | "assigned" | "available" {
  if (
    data.actor.role !== "owner" ||
    item.state !== "pending" ||
    !item.appeal?.priorReviewerId
  )
    return "blocked";
  const project = item.projectId
    ? data.projects.find((p) => p.id === item.projectId)
    : undefined;
  const prior = item.appeal.priorReviewerId;
  const author = data.members.find((m) => m.id === item.authorId);
  if (
    !author ||
    !canContribute(author.role) ||
    (item.projectId &&
      (!project ||
        (author.id !== data.actor.id &&
          !canContribute(memberRole(project, author.id)))))
  )
    return "author";
  let eligible = false;
  for (const member of data.members) {
    if (
      data.suspendedReviewerIds?.includes(member.id) ||
      member.id === prior ||
      member.id === item.appealExcluded ||
      member.id === author.id ||
      member.id === data.actor.id ||
      !canContribute(member.role)
    )
      continue;
    const role = project ? memberRole(project, member.id) : member.role;
    if (role !== "reviewer" || !covers(project, item, member.id, now + 1, now))
      continue;
    if (member.id === item.assignedReviewer) return "assigned";
    eligible = true;
  }
  if (eligible) return "available";
  if (
    !project?.controlled &&
    data.actor.id !== author.id &&
    data.actor.id !== item.appealExcluded &&
    data.actor.id !== prior
  )
    return "owner";
  return "blocked";
}
