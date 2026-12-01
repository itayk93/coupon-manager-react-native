import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchMonthlySummaries, type MonthlySummaryRow } from "@/lib/monthlySummaries";

export function useMonthlySummaries() {
  const { user } = useAuth();
  return useQuery<MonthlySummaryRow[]>({
    queryKey: ["monthly_summaries", user?.id],
    queryFn: () => fetchMonthlySummaries(user!.id),
    enabled: !!user?.id,
    staleTime: 60_000,
  });
}

export function useInvalidateMonthlySummaries() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return () => {
    if (user?.id) {
      void queryClient.invalidateQueries({ queryKey: ["monthly_summaries", user.id] });
    }
  };
}
