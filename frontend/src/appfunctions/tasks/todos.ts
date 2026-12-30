import type { MyTask } from "../../api/gen";
import type { Todo } from "../../shared/todo";
import { taskPath } from "./access";

export const taskTodos = (tasks: MyTask[], showClub: boolean): Todo[] =>
  tasks.map((t) => ({ key: t.id, to: taskPath(t), title: t.title, dueDate: t.dueDate, notes: [...(showClub ? [t.tenant.name] : []), ...(t.deputy ? ["als Vertretung"] : [])] }));
