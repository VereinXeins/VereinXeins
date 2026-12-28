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
      sx={{
        borderTop: 1,
        borderColor: "divider",
        // Everything has to fit on a phone, above all the button to the next page.
        "& .MuiTablePagination-selectLabel": { display: { xs: "none", sm: "block" } },
        "& .MuiTablePagination-toolbar": { px: { xs: 1, sm: 2 } },
        "& .MuiTablePagination-input": { ml: { xs: 0, sm: 1 }, mr: { xs: 1, sm: 4 } },
        "& .MuiTablePagination-actions": { ml: { xs: 0.5, sm: 2.5 } },
      }}
    />
  );
}
