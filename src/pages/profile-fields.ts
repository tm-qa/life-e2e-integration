/**
 * Which sheet column fills which field of the profile, by the label shown on the site. All categories share this list:
 * each shows only some of the fields. When the site gets a new field, add its label here and a column in the sheet.
 */
const COLUMNS: Record<string, string> = {
  // Tell us about the Insured
  'Is proposer & insured the same person ?': 'ProposerIsInsured',
  'Insured Name': 'Name',
  "Child's Name": 'Name',
  Gender: 'Gender',
  'Date of birth': 'DOB',
  'Approx. annual Income': 'AnnualIncome',
  'Smoke or Chew Tobacco': 'Tobacco',
  Pincode: 'Pincode',
  // Professional Details of Insured (Term)
  Occupation: 'Occupation',
  'Educational Qualification': 'Qualification',
  'Sum Assured Amount': 'SumAssured',
  // Suitability Questions
  'Life Stage': 'LifeStage',
  'Investment Goals': 'InvestmentGoal',
  'Risk Appetite': 'RiskAppetite',
  'Existing Life Insurance Policy Cover': 'ExistingCover',
  // How much would you like to invest? / Investment & Payout Details
  'Payment Frequency': 'PaymentFrequency',
  'Premium Frequency': 'PaymentFrequency',
  Amount: 'InvestmentAmount',
  'Invest for, i.e. premium paying term (PPT)': 'PayTerm',
  'Invest for (PPT)': 'PayTerm',
  'Pay for (Premium Payment Term)': 'PayTerm',
  'Policy Term (PT)': 'PolicyTerm',
  'Pension starts after (Deferment Period)': 'DefermentPeriod',
  'Get pension for': 'PensionFor',
  "Joint life member's date of birth": 'JointLifeDOB',
  // Save Your Quote
  'Customer Name': 'Name',
};

/** Asked again on "Tell us about the Proposer", for the other person. */
const PROPOSER_COLUMNS: Record<string, string> = {
  'Proposer Name': 'Proposer_Name',
  Gender: 'Proposer_Gender',
  'Date of Birth': 'Proposer_DOB',
  'Approx. annual Income': 'AnnualIncome',
};

export function column(step: string, label: string): string {
  const found = (step.includes('Proposer') ? PROPOSER_COLUMNS : COLUMNS)[label];
  if (found === undefined) {
    throw new Error(`The site has a new field '${label}' on '${step}': add it to profile-fields.ts and to the sheet`);
  }
  return found;
}
