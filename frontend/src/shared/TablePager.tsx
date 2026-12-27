import TablePagination from "@mui/material/TablePagination";

const smallest = 10;
const sizes = [smallest, 25, 50, 100];

type Props = {
  // -1 while the total is unknown.
  count: number;
  page: number;
  size: number;
  loading?: boolean;
  onPage: (page: number) => void;
  onSize: (size: number) => void;
};

export function TablePager({ count, page, size, loading, onPage, onSize }: Props) {
  if (count >= 0 && count <= smallest) {
    return null;
  }
  return (
    <TablePagination
      component="div"
      count={count}
      page={page}
      rowsPerPage={size}
      rowsPerPageOptions={sizes}
      onPageChange={(_, next) => onPage(next)}
      onRowsPerPageChange={(e) => onSize(Number(e.target.value))}
      slotProps={{ actions: { nextButton: loading ? { disabled: true } : {} } }}
      sx={{ borderTop: 1, borderColor: "divider" }}
    />
  );
}
