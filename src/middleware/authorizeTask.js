import supabase from "../lib/supabase.js";
import { AppError } from "../utils/AppError.js";

// Runs AFTER authorizeProject on routes nested under a task. Without it, a
// member of one project could put another project's task id in the URL.
export async function authorizeTask(req, res, next) {
  try {
    const { projectId, taskId } = req.params;
    const { data: task, error } = await supabase
      .from("tasks")
      .select("id")
      .eq("id", taskId)
      .eq("project_id", projectId)
      .single();
    if (error || !task) throw new AppError("Task not found", 404);
    next();
  } catch (err) {
    next(err);
  }
}
