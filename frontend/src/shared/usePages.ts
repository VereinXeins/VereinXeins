import { useState } from "react";

export function usePages<Row>(all: Row[] = [], initialSize = 25) {
  const [size, setSize] = useState(initialSize);
  const [wanted, setWanted] = useState(0);
  const page = Math.min(wanted, Math.max(0, Math.ceil(all.length / size) - 1));

  return {
    rows: all.slice(page * size, (page + 1) * size),
    pager: {
      count: all.length,
      page,
      size,
      onPage: setWanted,
      onSize: (next: number) => {
        setSize(next);
        setWanted(0);
      },
    },
  };
}
