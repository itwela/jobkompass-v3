import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import { api } from '@/convex/_generated/api';
import { isTrustedExportCaller, sessionConvexClient } from '@/lib/security/exportAuth';
import { enforceAiRateLimit } from '@/lib/rateLimit/guard';
import path from 'path';
import { latexServiceHeaders } from '@/lib/security/latexService';
import { stripControlChars } from '@/lib/resume/types';

// Helper function to escape LaTeX special characters
function escapeLatex(str: string | null | undefined) {
    if (!str) return '';
    return stripControlChars(str).replace(/([\\{}&$%#_^~])/g, '\\$1');
}

interface CoverLetterContent {
    personalInfo: {
        firstName: string;
        lastName: string;
        email: string;
        phone?: string;
        location?: string;
    };
    jobInfo: {
        company: string;
        position: string;
        hiringManagerName?: string;
        companyAddress?: string;
    };
    letterContent: {
        openingParagraph: string;
        bodyParagraphs: string[];
        closingParagraph: string;
    };
}

function getLatexServiceUrl() {
    if (process.env.NODE_ENV === 'development') return 'http://127.0.0.1:8080';
    return process.env.LATEX_SERVICE_URL ?? null;
}

export async function POST(req: NextRequest) {
    try {
        // Every call is a paid LaTeX compile, so it is never anonymous: either one of our own
        // Convex actions (shared secret; it has already checked the user's quota) or a
        // signed-in browser, which is rate limited.
        if (!isTrustedExportCaller(req)) {
            const client = await sessionConvexClient();
            const user = client ? await client.query(api.auth.currentUser, {}).catch(() => null) : null;
            if (!user) {
                return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
            }
            const limited = await enforceAiRateLimit(req, 'render');
            if (limited) return limited;
        }

        const { content } = (await req.json()) as { content: CoverLetterContent };

        if (!content) {
            return NextResponse.json({ error: 'Missing cover letter content' }, { status: 400 });
        }

        const LATEX_SERVICE_URL = getLatexServiceUrl();
        if (!LATEX_SERVICE_URL) {
            return NextResponse.json(
                { error: 'LaTeX service not configured', message: 'LATEX_SERVICE_URL environment variable is not set' },
                { status: 503 }
            );
        }

        const templatePath = path.join(process.cwd(), 'templates/coverletter/jakeCoverLetter.tex');
        if (!fs.existsSync(templatePath)) {
            return NextResponse.json({ error: 'Cover letter template not found' }, { status: 500 });
        }

        let latexTemplate = fs.readFileSync(templatePath, 'utf-8');

        // Build header
        const fullName = `${escapeLatex(content.personalInfo.firstName)} ${escapeLatex(content.personalInfo.lastName)}`;
        const contactParts: string[] = [];
        contactParts.push(escapeLatex(content.personalInfo.email));
        if (content.personalInfo.phone) {
            contactParts.push(escapeLatex(content.personalInfo.phone));
        }
        if (content.personalInfo.location) {
            contactParts.push(escapeLatex(content.personalInfo.location));
        }

        // Replace header placeholders - the contact line is built from contactParts so
        // missing phone/location don't leave a stray "$|$ $|$" in the header
        latexTemplate = latexTemplate.replace('{{YOUR NAME}}', () => fullName);
        latexTemplate = latexTemplate.replace(
            '{{YOUR-EMAIL}} $|$ {{YOUR-PHONE}} $|$ {{YOUR-LOCATION}}',
            () => contactParts.join(' $|$ ')
        );

        // Replace date
        const today = new Date().toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
        latexTemplate = latexTemplate.replace('{{DATE}}', () => escapeLatex(today));

        // Replace recipient info
        const hiringManagerName = content.jobInfo.hiringManagerName || 'Hiring Manager';
        latexTemplate = latexTemplate.replace('{{HIRING_MANAGER_NAME}}', () => escapeLatex(hiringManagerName));
        latexTemplate = latexTemplate.replace('{{COMPANY_NAME}}', () => escapeLatex(content.jobInfo.company));
        latexTemplate = latexTemplate.replace('{{COMPANY_ADDRESS}}', () => content.jobInfo.companyAddress ? escapeLatex(content.jobInfo.companyAddress) : '');

        // Replace salutation
        const salutation = content.jobInfo.hiringManagerName
            ? `${escapeLatex(content.jobInfo.hiringManagerName)}`
            : 'Hiring Manager';
        latexTemplate = latexTemplate.replace('{{SALUTATION}}', () => salutation);

        // Replace paragraphs
        latexTemplate = latexTemplate.replace('{{OPENING_PARAGRAPH}}', () => escapeLatex(content.letterContent.openingParagraph));

        const bodyContent = content.letterContent.bodyParagraphs
            .map(para => escapeLatex(para))
            .join('\n\n');
        latexTemplate = latexTemplate.replace('{{BODY_PARAGRAPHS}}', () => bodyContent);

        latexTemplate = latexTemplate.replace('{{CLOSING_PARAGRAPH}}', () => escapeLatex(content.letterContent.closingParagraph));

        // Replace signature name
        latexTemplate = latexTemplate.replace('{{YOUR NAME}}', () => fullName);

        // Compile via remote LaTeX service (same as resume exports)
        const uniqueId = Date.now().toString(36) + Math.random().toString(36).slice(2);
        const compileResponse = await fetch(`${LATEX_SERVICE_URL}/compile`, {
            method: 'POST',
            headers: latexServiceHeaders(),
            body: JSON.stringify({
                latex: latexTemplate,
                filename: `coverletter-${uniqueId}`,
            }),
        });

        if (!compileResponse.ok) {
            const errorData = await compileResponse.json().catch(() => ({}));
            const log = errorData.log ?? '';
            console.error('LaTeX service error', { status: compileResponse.status, error: errorData.error, log });
            return NextResponse.json({ error: 'LaTeX compilation failed' }, { status: 500 });
        }

        const { pdfBase64 } = await compileResponse.json();
        if (!pdfBase64) {
            return NextResponse.json({ error: 'LaTeX service did not return a PDF' }, { status: 500 });
        }

        const pdfBuffer = Buffer.from(pdfBase64, 'base64');

        // Create filename from user's name
        const firstName = content.personalInfo.firstName || '';
        const lastName = content.personalInfo.lastName || '';
        const safeFileName = `${firstName}-${lastName}`.replace(/[^a-zA-Z0-9-]/g, '') || 'coverletter';

        return new NextResponse(new Uint8Array(pdfBuffer), {
            headers: {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `attachment; filename="${safeFileName}-cover-letter.pdf"`,
                'Cache-Control': 'no-cache',
            },
            status: 200,
        });
    } catch (error) {
        console.error('Jake cover letter export error:', error);
        return NextResponse.json(
            { error: 'Failed to export cover letter' },
            { status: 500 }
        );
    }
}
