export type Industry = 'trade'|'claims'|'medical'|'finance';
export type Role = 'admin'|'supervisor'|'specialist'|'operator';
export type Row = Record<string, any>;

function camel(value: any): any {
  if(Array.isArray(value))return value.map(camel);
  if(value&&typeof value==='object'){
    const out:Row={};
    for(const [key,item] of Object.entries(value)){
      const name=key.replace(/_([a-z])/g,(_m,letter:string)=>letter.toUpperCase());
      out[name]=camel(item);
    }
    return out;
  }
  return value;
}

class PlatformApi {
  private accessToken:string|null=null;

  setToken(token:string|null):void{this.accessToken=token;}

  private async request<T>(path:string,options:RequestInit={}):Promise<T>{
    const headers=new Headers(options.headers);
    if(this.accessToken)headers.set('Authorization',`Bearer ${this.accessToken}`);
    if(options.body&&!(options.body instanceof Blob)&&!headers.has('Content-Type'))headers.set('Content-Type','application/json');
    const response=await fetch(`/api/v1${path}`,{...options,headers});
    const raw=await response.text();
    let data:any=null;
    try{data=raw?JSON.parse(raw):null;}catch{data=null;}
    if(!response.ok)throw new Error(data?.error??`Request failed (${response.status}).`);
    return camel(data) as T;
  }

  async signup(input:{fullName:string;email:string;password:string}){
    const result=await this.request<{token?:string;verificationRequired?:boolean}>('/auth/signup',{method:'POST',body:JSON.stringify(input)});
    if(result.token)this.setToken(result.token);
    return result;
  }
  async login(input:{email:string;password:string}){
    const result=await this.request<{token:string}>('/auth/login',{method:'POST',body:JSON.stringify(input)});
    this.setToken(result.token);return this.me();
  }
  async me(){return this.request<{user:Row;profile:Row;organizations:Array<{organization:Row;role:Role}>}>('/me');}
  async updateProfile(input:{fullName?:string;title?:string}){return this.request('/me',{method:'PATCH',body:JSON.stringify(input)});}
  async createOrganization(input:{name:string;legalCountry:string;primaryIndustry:Industry;enabledIndustries:Industry[]}){
    return this.request<{organization:Row;role:Role}>('/organizations',{method:'POST',body:JSON.stringify(input)});
  }
  async updateOrganization(orgId:string,input:Row){return this.request(`/organizations/${orgId}`,{method:'PATCH',body:JSON.stringify(input)});}
  async workspaces(orgId:string){return this.request<{workspaces:Row[]}>(`/organizations/${orgId}/workspaces`);}
  async integrations(orgId:string){return this.request<{integrations:Row[];connections:Row[];activity:Row[]}>(`/organizations/${orgId}/integrations`);}
  async requestIntegrationConnection(orgId:string,providerId:string,input:{scopes:string[];reason:string;storeDomain?:string}){return this.request<Row>(`/organizations/${orgId}/integrations/${encodeURIComponent(providerId)}/connect`,{method:'POST',body:JSON.stringify(input)});}
  async verifyIntegrationAccount(orgId:string,providerId:string){return this.request<Row>(`/organizations/${orgId}/integrations/${encodeURIComponent(providerId)}/account`);}
  async previewIntegrationResources(orgId:string,providerId:string){return this.request<{resources:Row[];contentIncluded:boolean;storedInExpertos:boolean}>(`/organizations/${orgId}/integrations/${encodeURIComponent(providerId)}/resources`);}
  async previewIntegrationMessages(orgId:string){return this.request<{messages:Array<{id:string;from:string;subject:string;date:string}>;contentIncluded:boolean;storedInExpertos:boolean}>(`/organizations/${orgId}/integrations/gmail/messages`);}
  async disconnectIntegration(orgId:string,providerId:string){return this.request<Row>(`/organizations/${orgId}/integrations/${encodeURIComponent(providerId)}`,{method:'DELETE'});}
  async members(orgId:string){return this.request<{members:Row[]}>(`/organizations/${orgId}/members`);}
  async invitations(orgId:string){return this.request<{invitations:Row[]}>(`/organizations/${orgId}/invitations`);}
  async invite(orgId:string,input:{email:string;role:Role}){return this.request<{invitation:Row;acceptanceToken:string}>(`/organizations/${orgId}/invitations`,{method:'POST',body:JSON.stringify(input)});}
  async acceptInvitation(token:string){return this.request(`/invitations/accept`,{method:'POST',body:JSON.stringify({token})});}
  async revokeInvitation(orgId:string,id:string){return this.request(`/organizations/${orgId}/invitations/${id}`,{method:'PATCH',body:JSON.stringify({status:'revoked'})});}
  async changeRole(orgId:string,membershipId:string,role:Role){return this.request(`/organizations/${orgId}/members/${membershipId}`,{method:'PATCH',body:JSON.stringify({role})});}
  async cases(orgId:string){return this.request<{cases:Row[]}>(`/organizations/${orgId}/cases`);}
  async createCase(orgId:string,input:Row){return this.request<{caseRecord:Row}>(`/organizations/${orgId}/cases`,{method:'POST',body:JSON.stringify(input)});}
  async updateCase(orgId:string,id:string,input:Row){return this.request<{caseRecord:Row}>(`/organizations/${orgId}/cases/${id}`,{method:'PATCH',body:JSON.stringify(input)});}
  async tasks(orgId:string){return this.request<{tasks:Row[]}>(`/organizations/${orgId}/tasks`);}
  async createTask(orgId:string,input:Row){return this.request<{task:Row}>(`/organizations/${orgId}/tasks`,{method:'POST',body:JSON.stringify(input)});}
  async updateTask(orgId:string,id:string,input:Row){return this.request<{task:Row}>(`/organizations/${orgId}/tasks/${id}`,{method:'PATCH',body:JSON.stringify(input)});}
  async documents(orgId:string){return this.request<{documents:Row[]}>(`/organizations/${orgId}/documents`);}
  async upload(orgId:string,file:File,industry:Industry,caseId?:string){
    const query=new URLSearchParams({industry});if(caseId)query.set('caseId',caseId);
    return this.request<{document:Row}>(`/organizations/${orgId}/documents?${query}`,{
      method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':file.name,'X-File-Media-Type':file.type},body:file
    });
  }
  async uploadVersion(orgId:string,id:string,file:File){return this.request(`/organizations/${orgId}/documents/${id}/versions`,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':file.name,'X-File-Media-Type':file.type},body:file});}
  async documentAccess(orgId:string,id:string){return this.request<{url:string;expiresInSeconds:number}>(`/organizations/${orgId}/documents/${id}/access`);}
  async reviews(orgId:string){return this.request<{reviews:Row[]}>(`/organizations/${orgId}/reviews`);}
  async createReview(orgId:string,input:Row){return this.request<{review:Row}>(`/organizations/${orgId}/reviews`,{method:'POST',body:JSON.stringify(input)});}
  async decideReview(orgId:string,id:string,input:Row){return this.request<{review:Row}>(`/organizations/${orgId}/reviews/${id}`,{method:'PATCH',body:JSON.stringify(input)});}
  async notifications(orgId:string){return this.request<{notifications:Row[]}>(`/organizations/${orgId}/notifications`);}
  async markNotificationRead(orgId:string,id:string,read:boolean){return this.request(`/organizations/${orgId}/notifications/${id}`,{method:'PATCH',body:JSON.stringify({read})});}
  async industryCase(orgId:string,industry:Industry,caseId:string){return this.request<Row>(`/organizations/${orgId}/industries/${industry}/cases/${caseId}`);}
  async saveIndustryWorkflow(orgId:string,industry:Industry,caseId:string,input:Row){return this.request<Row>(`/organizations/${orgId}/industries/${industry}/cases/${caseId}`,{method:'PUT',body:JSON.stringify(input)});}
  async analyzeIndustry(orgId:string,industry:Industry,caseId:string,input:Row){return this.request<Row>(`/organizations/${orgId}/industries/${industry}/cases/${caseId}/analyze`,{method:'POST',body:JSON.stringify(input)});}
  async industryKnowledge(orgId:string,industry:Industry,jurisdiction:string){const query=new URLSearchParams({jurisdiction});return this.request<Row>(`/organizations/${orgId}/industries/${industry}/knowledge?${query}`);}
  async createIndustryKnowledge(orgId:string,industry:Industry,input:Row){return this.request<Row>(`/organizations/${orgId}/industries/${industry}/knowledge`,{method:'POST',body:JSON.stringify(input)});}
  async updateIndustryKnowledge(orgId:string,industry:Industry,id:string,status:'approved'|'retired'){return this.request<Row>(`/organizations/${orgId}/industries/${industry}/knowledge/${id}`,{method:'PATCH',body:JSON.stringify({status})});}
  async improvement(orgId:string){return this.request<Row>(`/organizations/${orgId}/improvement`);}
  async improvementRuns(orgId:string){return this.request<{runs:Row[]}>(`/organizations/${orgId}/improvement/ai-runs`);}
  async submitImprovementFeedback(orgId:string,input:Row){return this.request<Row>(`/organizations/${orgId}/improvement/feedback`,{method:'POST',body:JSON.stringify(input)});}
  async reviewImprovementFeedback(orgId:string,id:string,input:{status:'approved'|'rejected';reviewNotes:string}){return this.request<Row>(`/organizations/${orgId}/improvement/feedback/${id}`,{method:'PATCH',body:JSON.stringify(input)});}
  async createPromptVersion(orgId:string,input:Row){return this.request<Row>(`/organizations/${orgId}/improvement/prompts`,{method:'POST',body:JSON.stringify(input)});}
  async evaluatePromptVersion(orgId:string,input:{industry:Industry;promptVersionId:string}){return this.request<Row>(`/organizations/${orgId}/improvement/evaluations`,{method:'POST',body:JSON.stringify(input)});}
  async releasePromptVersion(orgId:string,id:string,input:{evaluationRunId:string;rationale:string}){return this.request<Row>(`/organizations/${orgId}/improvement/prompts/${id}/release`,{method:'POST',body:JSON.stringify(input)});}
  async rollbackPromptVersion(orgId:string,id:string,input:{rationale:string}){return this.request<Row>(`/organizations/${orgId}/improvement/prompts/${id}/rollback`,{method:'POST',body:JSON.stringify(input)});}
  async audit(orgId:string){return this.request<{events:Row[]}>(`/organizations/${orgId}/audit-events`);}
  async signOut(){this.setToken(null);}
}

export const platformApi=new PlatformApi();
