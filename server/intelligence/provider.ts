import { GoogleGenAI } from '@google/genai';

export type ModelGenerationRequest = Parameters<GoogleGenAI['models']['generateContent']>[0];
export type ModelGenerationResponse = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;

export interface IntelligenceProvider {
  readonly name: string;
  generateContent(request: ModelGenerationRequest): Promise<ModelGenerationResponse>;
}

export class GeminiProvider implements IntelligenceProvider {
  readonly name = 'gemini';
  constructor(private readonly client: GoogleGenAI) {}
  generateContent(request: ModelGenerationRequest): Promise<ModelGenerationResponse> {
    return this.client.models.generateContent(request);
  }
}
