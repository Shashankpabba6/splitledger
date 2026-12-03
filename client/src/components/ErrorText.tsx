import { ApiError } from "../lib/api";

export default function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError
    ? error.details?.length ? error.details.map((d) => `${d.path}: ${d.message}`).join(" · ") : error.message
    : "Something went wrong";
  return <p className="error" role="alert">{msg}</p>;
}
