// Original IAN TECH learning catalogue inspired by public CBE feature research.
// Subject names are curriculum facts; no third-party book content is copied.
export type Grade = 7 | 8 | 9 | 10 | 11;
export interface Book { grade: Grade; subject: string; strands: string[]; free: boolean }
const junior = ["Mathematics","English","Kiswahili","Integrated Science","Pre-Technical Studies","Agriculture","Social Studies","Creative Arts and Sports"];
const g10 = ["Essential Mathematics","Core Mathematics","English","Kiswahili","Biology","Chemistry","Physics","Computer Studies","Geography","History and Citizenship","Business Studies","Agriculture","Christian Religious Education","Creative Arts"];
const g11 = ["Essential Mathematics","Core Mathematics","English","Literature in English","Kiswahili","Fasihi ya Kiswahili","Biology","Chemistry","Physics","Computer Studies","Geography","History and Citizenship","Business Studies","Agriculture","Christian Religious Education","Islamic Religious Education","Home Science","Aviation Technology","Marine and Fisheries Technology","Metalwork","Woodwork","Power Mechanics","Music and Dance","Theatre and Film","Sports and Recreation","French","German","Chinese"];
const strandsFor = (s: string) => s.includes("Math") ? ["Numbers","Algebra","Geometry and Measurement","Data Handling and Probability"]
  : s.includes("Science") || ["Biology","Chemistry","Physics"].includes(s) ? ["Living Things","Matter and Materials","Energy","Earth and Space"]
  : s.includes("English") || s.includes("Kiswahili") || s.includes("Literature") || s.includes("Fasihi") ? ["Listening and Speaking","Reading","Grammar in Use","Writing"]
  : ["Foundations","Core Concepts","Practical Skills","Community Application"];
const freeFor = (grade: Grade, subject: string) => grade <= 9 ? ["English","Social Studies"].includes(subject) : ["English","Computer Studies"].includes(subject);
export const BOOKS: Book[] = [
  ...([7,8,9] as Grade[]).flatMap((grade) => junior.map((subject) => ({ grade, subject, strands: strandsFor(subject), free: freeFor(grade, subject) }))),
  ...g10.map((subject) => ({ grade: 10 as Grade, subject, strands: strandsFor(subject), free: freeFor(10, subject) })),
  ...g11.map((subject) => ({ grade: 11 as Grade, subject, strands: strandsFor(subject), free: freeFor(11, subject) })),
];
export const LABS = [
  { id:"computer-foundations", title:"Computer Foundations", lessons:12, blurb:"Mouse, keyboard, files and staying organised." },
  { id:"typing-studio", title:"Typing Studio", lessons:15, blurb:"Speed, accuracy and timed typing games." },
  { id:"documents", title:"Documents, Sheets & Slides", lessons:6, blurb:"Create school documents and simple budgets." },
  { id:"internet", title:"Internet & Communication", lessons:7, blurb:"Search well, email safely, share responsibly." },
  { id:"safety-ai", title:"Digital Safety & Responsible AI", lessons:7, blurb:"Spot fake M-Pesa messages, protect privacy, check AI answers." },
  { id:"coding", title:"Coding Starter", lessons:8, blurb:"Logic, sequences and first small programs." },
];
export interface CeaQuestion { id:string; grade:Grade; subject:string; strand:string; level:number; prompt:string; choices:string[]; answer:number; explanation:string }
const q = (id:string,grade:Grade,subject:string,strand:string,level:number,prompt:string,choices:string[],answer:number,explanation:string):CeaQuestion=>({id,grade,subject,strand,level,prompt,choices,answer,explanation});
export const CEA_QUESTIONS: CeaQuestion[] = [
  q("m1",7,"Mathematics","Numbers",2,"What is 3/4 of 48?",["12","24","36","40"],2,"48 ÷ 4 = 12, then 12 × 3 = 36."),
  q("m2",7,"Mathematics","Algebra",3,"If x + 7 = 19, x = ?",["10","11","12","13"],2,"19 − 7 = 12."),
  q("m3",8,"Mathematics","Geometry and Measurement",4,"A rectangle is 9 cm by 4 cm. Its perimeter is?",["13 cm","26 cm","36 cm","52 cm"],1,"2 × (9 + 4) = 26 cm."),
  q("m4",9,"Mathematics","Data Handling and Probability",5,"Mean of 4, 6, 10, 12 is?",["7","8","9","10"],1,"Sum 32 ÷ 4 = 8."),
  q("s1",7,"Integrated Science","Living Things",2,"Which organ pumps blood around the body?",["Liver","Heart","Lung","Kidney"],1,"The heart pumps blood."),
  q("s2",8,"Integrated Science","Energy",4,"Which is a renewable energy source?",["Coal","Diesel","Solar","Petrol"],2,"Solar energy is renewable."),
  q("e1",7,"English","Grammar in Use",2,"Choose the correct sentence.",["She go to school.","She goes to school.","She going school.","She gone school."],1,"Third person singular takes 'goes'."),
  q("e2",9,"English","Reading",5,"A 'summary' should mainly contain…",["Every example","Main points only","Your opinion","New facts"],1,"A summary keeps main points."),
  q("ss1",7,"Social Studies","Foundations",2,"Kenya's capital city is…",["Mombasa","Kisumu","Nairobi","Nakuru"],2,"Nairobi is the capital."),
  q("cs1",10,"Computer Studies","Foundations",3,"Which device is an input device?",["Monitor","Printer","Keyboard","Speaker"],2,"A keyboard sends input to the computer."),
  q("cs2",11,"Computer Studies","Practical Skills",6,"A strong password should…",["Be your birth date","Be shared with friends","Mix letters, numbers and symbols","Be '123456'"],2,"Long mixed passwords are harder to guess."),
  q("b1",10,"Biology","Living Things",4,"Photosynthesis mainly happens in the…",["Root","Leaf","Stem bark","Flower petal"],1,"Leaves contain chlorophyll for photosynthesis."),
];
export const PLANS = [
  { id:"basic", name:"Basic", priceKes:0, unit:"forever", features:["2 free subjects per learner","Sample chapters in other subjects","1 adaptive CEA per day","Parent weekly summary"] },
  { id:"premium", name:"Premium", priceKes:10, unit:"per learner per day", features:["All books for the grade","Unlimited adaptive CEAs + revision queue","All Labs","Offline bookmarks","Up to 3 learner profiles","No auto-renewal — choose your days"] },
  { id:"teacher", name:"Teacher", priceKes:0, unit:"forever", features:["Up to 3 subjects at your level","Lesson plans, worksheets and CEAs","Recommend resources","Curriculum coverage view","Labs included"] },
] as const;
