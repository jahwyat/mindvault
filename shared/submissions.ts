// Player-written questions.
export interface QuestionDraft {
  categoryId: string;
  question: string;
  answers: string[];
  correctIndex: number;
  difficulty?: number;
  explanation?: string;
}

export interface MySubmission {
  id: number;
  categoryId: string;
  question: string;
  status: "pending" | "approved" | "rejected";
  createdAt: number;
}
