declare module 'gltf-validator' {
  export interface ValidationMessage {
    code: string;
    message: string;
    severity: number;
    pointer?: string;
  }
  export interface ValidationResult {
    info?: {
      version?: string;
      generator?: string;
    };
    issues?: {
      numErrors?: number;
      numWarnings?: number;
      numInfos?: number;
      numHints?: number;
      messages?: ValidationMessage[];
    };
  }
  export function validateBytes(
    asset: Uint8Array,
    options?: { maxIssues?: number }
  ): Promise<ValidationResult>;
}
