import React, { useState, useCallback, useMemo } from 'react';
import ReactDOM from 'react-dom/client';

declare const JSZip: any;

interface SubtitleBlock {
    index: number;
    time: string;
    textLines: string[];
}

interface SrtFile {
    id: string;
    fileName: string;
    subtitleBlocks: SubtitleBlock[];
    textToTranslate: string;
    originalLineCount: number;
    finalSrt: string;
}

const DEEPL_LANGUAGES = {
  'ID': 'Indonesian', 'BG': 'Bulgarian', 'ZH': 'Chinese', 'CS': 'Czech', 'DA': 'Danish', 'NL': 'Dutch',
  'EN': 'English', 'ET': 'Estonian', 'FI': 'Finnish', 'FR': 'French', 'DE': 'German',
  'EL': 'Greek', 'HU': 'Hungarian', 'IT': 'Italian', 'JA': 'Japanese', 'LV': 'Latvian',
  'LT': 'Lithuanian', 'PL': 'Polish', 'PT': 'Portuguese', 'RO': 'Romanian', 'RU': 'Russian',
  'SK': 'Slovak', 'SL': 'Slovenian', 'ES': 'Spanish', 'SV': 'Swedish', 'TR': 'Turkish', 'UK': 'Ukrainian'
};

const CHARACTER_LIMIT = 4800; // A safe limit below 5000

const App: React.FC = () => {
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [srtFiles, setSrtFiles] = useState<SrtFile[]>([]);
    const [pastedChunks, setPastedChunks] = useState<string[]>([]);
    const [translationChunks, setTranslationChunks] = useState<string[]>([]);
    const [currentChunkIndex, setCurrentChunkIndex] = useState(0);
    const [targetLang, setTargetLang] = useState<string>('ID');

    const parseSrt = (srtContent: string): SubtitleBlock[] => {
        const blocks = srtContent.trim().split(/\r?\n\r?\n/);
        return blocks.map(block => {
            const lines = block.split(/\r?\n/);
            if (lines.length < 3) return null; // Basic validation
            const index = parseInt(lines[0], 10);
            const time = lines[1];
            const textLines = lines.slice(2);
            return { index, time, textLines };
        }).filter((b): b is SubtitleBlock => b !== null && !isNaN(b.index) && b.time.includes('-->') && b.textLines.length > 0);
    };
    
    const generateChunks = (text: string) => {
        if (text.length <= CHARACTER_LIMIT) {
            setTranslationChunks([text]);
            setPastedChunks(['']);
            return;
        }

        const lines = text.split('\n');
        const chunks: string[] = [];
        let currentChunk = '';

        for (const line of lines) {
            if (currentChunk.length + line.length + 1 > CHARACTER_LIMIT) {
                chunks.push(currentChunk.trim());
                currentChunk = '';
            }
            currentChunk += line + '\n';
        }

        if (currentChunk) {
            chunks.push(currentChunk.trim());
        }
        
        setTranslationChunks(chunks);
        setPastedChunks(new Array(chunks.length).fill(''));
    };

    const handleFileSelect = useCallback(async (files: FileList | null) => {
        if (!files || files.length === 0) return;

        const filePromises = Array.from(files).map(file => {
            return new Promise<SrtFile | null>((resolve, reject) => {
                if (!file.name.toLowerCase().endsWith('.srt')) {
                    alert(`File "${file.name}" bukan file .srt dan akan dilewati.`);
                    resolve(null);
                    return;
                }

                const reader = new FileReader();
                reader.onload = (e) => {
                    try {
                        const content = e.target?.result as string;
                        const subtitleBlocks = parseSrt(content);
                        if (subtitleBlocks.length === 0) {
                             alert(`File "${file.name}" tampaknya kosong atau formatnya tidak valid.`);
                             resolve(null);
                             return;
                        }
                        const textToTranslate = subtitleBlocks.map(block => block.textLines.join('\n')).join('\n');
                        const originalLineCount = subtitleBlocks.reduce((sum, block) => sum + block.textLines.length, 0);
                        
                        resolve({
                            id: file.name + '-' + Date.now(),
                            fileName: file.name,
                            subtitleBlocks,
                            textToTranslate,
                            originalLineCount,
                            finalSrt: '',
                        });
                    } catch (error) {
                        reject(error);
                    }
                };
                reader.onerror = reject;
                reader.readAsText(file);
            });
        });

        try {
            const results = await Promise.all(filePromises);
            const validFiles = results.filter((f): f is SrtFile => f !== null);
            if (validFiles.length > 0) {
                setSrtFiles(validFiles);
                const combinedText = validFiles.map(file => file.textToTranslate).join('\n');
                generateChunks(combinedText);
                setCurrentChunkIndex(0);
                setStep(2);
            }
        } catch (error) {
            console.error("Gagal memproses file:", error);
            alert("Terjadi kesalahan saat membaca file.");
        }
    }, []);
    
    const handleCopyToClipboardAndOpenDeepL = () => {
        navigator.clipboard.writeText(translationChunks[currentChunkIndex]).then(() => {
            alert(`Teks Bagian ${currentChunkIndex + 1} telah disalin ke clipboard!`);
            window.open(`https://www.deepl.com/translator#auto/${targetLang}`, '_blank');
        });
    };
    
    const handleRebuildSrt = () => {
        const pastedTranslation = pastedChunks.join('\n').trim();
        if (!pastedTranslation) {
            alert('Silakan tempel teks terjemahan terlebih dahulu.');
            return;
        }

        const translatedLines = pastedTranslation.split(/\r?\n/).filter(line => line.trim() !== '');
        let lineCursor = 0;
        
        const updatedFiles = srtFiles.map(file => {
            let srtOutput = '';
            
            file.subtitleBlocks.forEach(block => {
                const requiredLines = block.textLines.length;
                const newTextLines = translatedLines.slice(lineCursor, lineCursor + requiredLines);
                lineCursor += requiredLines;

                srtOutput += `${block.index}\n`;
                srtOutput += `${block.time}\n`;
                srtOutput += `${newTextLines.join('\n')}\n\n`;
            });

            return { ...file, finalSrt: srtOutput };
        });
        
        setSrtFiles(updatedFiles);
        setStep(3);
    };

    const handleNextChunk = () => {
        if (!pastedChunks[currentChunkIndex].trim()) {
            alert(`Harap tempel hasil terjemahan untuk Bagian ${currentChunkIndex + 1}.`);
            return;
        }
        if (currentChunkIndex < translationChunks.length - 1) {
            setCurrentChunkIndex(currentChunkIndex + 1);
        }
    };

    const handlePastedChunkChange = (value: string) => {
        const newPastedChunks = [...pastedChunks];
        newPastedChunks[currentChunkIndex] = value;
        setPastedChunks(newPastedChunks);
    };
    
    const handleDownload = (file: SrtFile) => {
        const blob = new Blob([file.finalSrt], { type: 'text/plain;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        const baseName = file.fileName.replace(/\.srt$/i, '');
        a.download = `${baseName}.${targetLang.toLowerCase()}.dpl.srt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const handleDownloadAll = async () => {
        const zip = new JSZip();

        srtFiles.forEach(file => {
            const baseName = file.fileName.replace(/\.srt$/i, '');
            const newFileName = `${baseName}.${targetLang.toLowerCase()}.dpl.srt`;
            zip.file(newFileName, file.finalSrt);
        });

        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `translated_files_${targetLang.toLowerCase()}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    const handleReset = () => {
        setStep(1);
        setSrtFiles([]);
        setPastedChunks([]);
        setTranslationChunks([]);
        setCurrentChunkIndex(0);
    };

    const onDragOver = (e: React.DragEvent) => e.preventDefault();
    const onDrop = (e: React.DragEvent) => {
        e.preventDefault();
        const files = e.dataTransfer.files;
        if (files && files.length > 0) {
            handleFileSelect(files);
        }
    };
    
    const StepIndicator = () => (
        <div className="step-indicator">
            <div className={`step ${step >= 1 ? 'active' : ''}`}>
                <div className="step-circle">1</div>
                <div className="step-label">Unggah</div>
            </div>
            <div className={`step ${step >= 2 ? 'active' : ''}`}>
                <div className="step-circle">2</div>
                <div className="step-label">Terjemahkan</div>
            </div>
            <div className={`step ${step >= 3 ? 'active' : ''}`}>
                <div className="step-circle">3</div>
                <div className="step-label">Unduh</div>
            </div>
        </div>
    );

    const isLastChunk = currentChunkIndex === translationChunks.length - 1;

    return (
        <>
            <div className="container">
                <h1>Penerjemah File SRT</h1>
                <StepIndicator />

                {step === 1 && (
                    <div
                        className="file-uploader"
                        onClick={() => document.getElementById('file-input')?.click()}
                        onDragOver={onDragOver}
                        onDrop={onDrop}
                    >
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5a4.5 4.5 0 0 1-1.41-8.775 5.25 5.25 0 0 1 10.233-2.33 3 3 0 0 1 3.758 3.848A3.752 3.752 0 0 1 18 19.5H6.75Z" />
                        </svg>
                        <p>Letakkan file .srt Anda di sini atau <span>klik untuk memilih</span>.</p>
                        <small>Anda dapat memilih beberapa file sekaligus.</small>
                        <input
                            id="file-input"
                            type="file"
                            accept=".srt"
                            multiple
                            style={{ display: 'none' }}
                            onChange={(e) => handleFileSelect(e.target.files)}
                        />
                    </div>
                )}
                
                {step === 2 && (
                    <>
                         {translationChunks.length > 1 && (
                            <h3 style={{textAlign: 'center', marginTop: 0, marginBottom: '1rem'}}>
                                Bagian {currentChunkIndex + 1} dari {translationChunks.length}
                            </h3>
                        )}
                        <div className="form-group">
                             <label htmlFor="target-lang">Bahasa Tujuan</label>
                            <select id="target-lang" value={targetLang} onChange={e => setTargetLang(e.target.value)}>
                                {Object.entries(DEEPL_LANGUAGES).map(([code, name]) => (
                                    <option key={code} value={code}>{name}</option>
                                ))}
                            </select>
                        </div>
                        <div className="form-group">
                            <label>1. Salin teks ini dan buka DeepL</label>
                            <textarea value={translationChunks[currentChunkIndex]} readOnly />
                        </div>
                         <div className="button-group" style={{ marginBottom: '1.5rem' }}>
                            <button className="btn" onClick={handleCopyToClipboardAndOpenDeepL}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M4 1.5H3a2 2 0 0 0-2 2V14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3.5a2 2 0 0 0-2-2h-1v1h1a1 1 0 0 1 1 1V14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1h1v-1z"/><path d="M9.5 1a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5h-3a.5.5 0 0 1-.5-.5v-1a.5.5 0 0 1 .5-.5h3zM-1 8a.5.5 0 0 1 .5-.5h15a.5.5 0 0 1 0 1H-.5A.5.5 0 0 1-1 8z"/></svg>
                                Salin & Buka DeepL
                            </button>
                        </div>
                        <div className="form-group">
                           <label htmlFor="pasted-text">2. Tempel teks hasil terjemahan di sini</label>
                            <textarea 
                                id="pasted-text"
                                placeholder={`Tempel teks terjemahan untuk Bagian ${currentChunkIndex + 1} di sini...`}
                                value={pastedChunks[currentChunkIndex]}
                                onChange={e => handlePastedChunkChange(e.target.value)}
                            />
                        </div>
                        <div className="button-group">
                             {isLastChunk ? (
                                <button className="btn" onClick={handleRebuildSrt} disabled={!pastedChunks[currentChunkIndex]?.trim()}>
                                    Bangun Ulang File SRT
                                </button>
                            ) : (
                                <button className="btn" onClick={handleNextChunk} disabled={!pastedChunks[currentChunkIndex]?.trim()}>
                                    Lanjut ke Bagian Berikutnya
                                </button>
                            )}
                            <button className="btn btn-secondary" onClick={handleReset}>
                                Mulai Lagi
                            </button>
                        </div>
                    </>
                )}

                {step === 3 && (
                    <>
                        <h2>Unduh File Hasil Terjemahan</h2>
                        <p>File Anda telah berhasil diproses. Klik untuk mengunduh.</p>
                        <ul className="download-list">
                            {srtFiles.map(file => (
                                <li key={file.id}>
                                    <span>{file.fileName}</span>
                                    <button className="btn" onClick={() => handleDownload(file)}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/><path d="M7.646 11.854a.5.5 0 0 0 .708 0l3-3a.5.5 0 0 0-.708-.708L8.5 10.293V1.5a.5.5 0 0 0-1 0v8.793L5.354 8.146a.5.5 0 1 0-.708.708l3 3z"/></svg>
                                        Unduh
                                    </button>
                                </li>
                            ))}
                        </ul>
                         <div className="button-group">
                             {srtFiles.length > 1 && (
                                <button className="btn" onClick={handleDownloadAll}>
                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" viewBox="0 0 16 16"><path d="M4 0h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2zm0 1a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H4z"/><path d="M6 4h4a.5.5 0 0 1 .5.5v1a.5.5 0 0 1-.5.5H6a.5.5 0 0 1-.5-.5v-1A.5.5 0 0 1 6 4zm-1 3.5a.5.5 0 0 1 .5-.5h6a.5.5 0 0 1 0 1h-6a.5.5 0 0 1-.5-.5z"/></svg>
                                    Unduh Semua (.zip)
                                </button>
                             )}
                            <button className="btn btn-secondary" onClick={handleReset}>
                                Terjemahkan File Lain
                            </button>
                        </div>
                    </>
                )}
            </div>
            <p className="footer-note">
                Dibuat untuk menyederhanakan proses terjemahan. <br />
                Aplikasi ini tidak berafiliasi dengan DeepL.
            </p>
        </>
    );
};

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(<App />);