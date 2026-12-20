/**
 * Headers for every request to the LaTeX compile service. The service refuses any
 * request without `x-latex-token` matching its own LATEX_SERVICE_TOKEN, so only our
 * servers can compile (it would otherwise compile raw LaTeX for anyone who finds the URL).
 */
export function latexServiceHeaders(): Record<string, string> {
  const token = process.env.LATEX_SERVICE_TOKEN;
  if (!token) console.error("LATEX_SERVICE_TOKEN is not set; the compile service will refuse this request.");
  return {
    "Content-Type": "application/json",
    "x-latex-token": token ?? "",
  };
}
