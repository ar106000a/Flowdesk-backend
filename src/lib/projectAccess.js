import supabase from "./supabase.js";

// The user's membership of a project, or null. Used by both the HTTP routes
// and the socket server so they agree on who may see a project.
export async function getProjectMember(projectId, userId) {
  const { data, error } = await supabase
    .from("project_members")
    .select("id, role")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .single();
  return error ? null : data;
}
