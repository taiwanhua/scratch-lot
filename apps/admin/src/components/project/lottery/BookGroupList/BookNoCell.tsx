import { Stack } from "@repo/ui/stack";
import { Typography } from "@repo/ui/typography";

interface BookNoCellProps {
  bookNo: string;
  /** 本號下面的說明(灰字);不給 = 沒有 */
  detail: string | undefined;
  /** 這列的問題(紅字);不給 = 沒有 */
  error: string | undefined;
}

/** 列的問題紅字(卡片 / 表格共用);沒有問題 = 不顯示。 */
export const RowError = ({ error }: { error: string | undefined }) =>
  error === undefined ? null : (
    <Typography variant="caption" color="error" component="p">
      {error}
    </Typography>
  );

/** 明細表格的本號欄:本號,下面接說明(灰字)與問題(紅字)。 */
export const BookNoCell = ({ bookNo, detail, error }: BookNoCellProps) =>
  detail === undefined && error === undefined ? (
    bookNo
  ) : (
    <Stack spacing={0.25}>
      <span>{bookNo}</span>
      {detail !== undefined && (
        <Typography variant="caption" color="textSecondary">
          {detail}
        </Typography>
      )}
      <RowError error={error} />
    </Stack>
  );
