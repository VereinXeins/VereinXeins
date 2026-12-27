import { skipToken, useQuery } from "@tanstack/react-query";

import { getOwnPicture } from "../../api/gen";
import { useMe } from "../auth/session";

// Returns the own picture as a data URL: the content security policy allows no blob URLs.
export function useOwnPicture(): string | undefined {
  const { pictureUpdatedAt, mustChangePassword } = useMe().user;
  const { data } = useQuery({
    queryKey: ["ownPicture", pictureUpdatedAt],
    queryFn: pictureUpdatedAt && !mustChangePassword ? loadPicture : skipToken,
    staleTime: Infinity,
  });
  return pictureUpdatedAt ? data : undefined;
}

async function loadPicture(): Promise<string> {
  const { data } = await getOwnPicture({ throwOnError: true, parseAs: "blob" });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("picture could not be read"));
    reader.readAsDataURL(data);
  });
}
