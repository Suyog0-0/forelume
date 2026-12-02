async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`API error ${response.status}`);
  return response.json();
}

export const getLatest = () => get("/api/latest");
export const getCompare = (variable, lead, hours) => get(`/api/compare?variable=${variable}&lead=${lead}&hours=${hours}`);
export const getScoreboard = (variable) => get(`/api/scoreboard?variable=${variable}`);
export const getOps = () => get("/api/ops");
