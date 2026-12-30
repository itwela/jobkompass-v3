import type { ResumeContent } from "../resume/types";
import type { ResumeMarks } from "./resumeChanges";

/**
 * The example shown before someone adds their own resume. Jordan, both employers and the job
 * are made up. `content` and `marks` are what the real tailoring pipeline (lib/resume/tailorCore.ts)
 * returned for this base resume and job on Dec 30 2026, not edited: the screen says JobKompass
 * wrote it, so replace it only with another real run.
 */
export const SAMPLE: {
  job: { title: string; company: string };
  content: ResumeContent;
  marks: ResumeMarks;
  changes: { title: string; before?: string; text: string }[];
} = {
  job: { title: "Backend Developer", company: "Riverbend Freight" },
  changes: [
    { title: "Summary", before: "Software developer who builds internal tools for logistics teams.", text: "Software developer building internal tools for logistics teams with Python, FastAPI, and PostgreSQL. Built a driver app API, moved delivery records from spreadsheets into PostgreSQL, and built a React dashboard dispatchers use to assign deliveries." },
    { title: "Northgate Logistics", text: "The driver app API moved to the top, because this job is about APIs." },
    { title: "Left out", text: "Training dispatchers. It didn't match what this job asks for." },
  ],
  marks: {"summary": true, "skills": false, "experience": [0, 1], "projects": []},
  content: {
    "personalInfo": {
      "firstName": "Jordan",
      "lastName": "Avery",
      "email": "jordan@example.com",
      "phone": "(555) 014-2870",
      "location": "Atlanta, GA",
      "summary": "Software developer building internal tools for logistics teams with Python, FastAPI, and PostgreSQL. Built a driver app API, moved delivery records from spreadsheets into PostgreSQL, and built a React dashboard dispatchers use to assign deliveries."
    },
    "skills": {
      "technical": [
        "React",
        "JavaScript",
        "PostgreSQL",
        "Python",
        "FastAPI",
        "Git"
      ],
      "additional": [
        "Technical writing",
        "User training"
      ]
    },
    "experience": [
      {
        "company": "Northgate Logistics",
        "title": "Software Developer",
        "date": "Mar 2024 - Present",
        "location": "Atlanta, GA",
        "details": [
          "Built the driver app API with Python and FastAPI",
          "Moved delivery records from spreadsheets into PostgreSQL",
          "Built a React dashboard dispatchers use to assign deliveries"
        ]
      },
      {
        "company": "Peachtree Dental Group",
        "title": "IT Support Specialist",
        "date": "Jun 2022 - Feb 2024",
        "location": "Atlanta, GA",
        "details": [
          "Built Python scripts that send appointment reminder emails",
          "Supported four offices by fixing laptops, printers and phones"
        ]
      }
    ],
    "education": [
      {
        "name": "State University",
        "degree": "B.S. Computer Science",
        "startDate": "2018",
        "endDate": "2022"
      }
    ],
    "projects": [],
    "certifications": []
  } as ResumeContent,
};
