import { searchReviews } from "./suggestReviews";
import type { Item } from "../shared/work";
type Request = {
  items: Item[];
  candidates: string[];
  occupied: string[];
  allowed: Map<string, Set<string>>;
  history: Item[];
  budget: number;
};
self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { items, candidates, allowed, occupied, history, budget } = data;
  self.postMessage(
    searchReviews(
      items,
      candidates,
      (item, id) => allowed.get(item.id)?.has(id) === true,
      occupied,
      history,
      budget,
    ),
  );
};
