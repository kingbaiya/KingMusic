export const hotChartId = '3778678';
export const dailyKey = ['netease-home', 'daily'];
const minute = 60000;

export function chinaDay(now = Date.now()) {
  return new Date(now + 8 * 60 * minute).toISOString().slice(0, 10);
}

export function homeFeedQuery(request, daily, day) {
  const body = daily
    ? { op: 'daily' }
    : { op: 'link', key: 'netease', input: hotChartId };
  return {
    queryKey: daily ? [...dailyKey, day] : ['netease-home', 'hot', hotChartId],
    staleTime: (daily ? 60 : 30) * minute,
    gcTime: 60 * minute,
    // Let an in-flight read finish if the listener briefly opens search.
    queryFn: async () => {
      const result = await request('/playlist-import', body);
      if (!result.songs?.length) throw new Error('网易云暂未返回歌曲');
      return result.songs;
    },
  };
}
